import { redis } from '@scraper/clients'
import Config from '@scraper/Config/Config'
import { InSISRateLimitError } from '@scraper/Errors/InSISErrors'
import { logger } from '@scraper/logger'
import { InSISBreakerService } from '@scraper/Services/InSISBreakerService'

/**
 * Global outbound rate limit for InSIS.
 *
 * Parallelism in this service is nested and multiplicative: replicas, worker concurrency, then each
 * job's internal fan-out (faculties, catalog combinations, BFS levels, enqueue batches). The number
 * that matters to InSIS is the product of those layers,
 * so it is bounded here instead: one Redis-backed token bucket that every outbound request passes
 * through. Because the bucket lives in Redis it holds across replicas, across worker concurrency
 * and across every job type, and it cannot be defeated by scaling the service or by a future job
 * that adds another fan-out layer.
 */

/** Single bucket shared by every scraper replica. One process, one job type, one key. */
const BUCKET_KEY = 'scraper:insis:rate_limit'

/** A job waits this long when the limiter cannot give it a slot. It asked InSIS for nothing, so it keeps its attempts. */
const RETRY_AFTER_NO_SLOT_SECONDS = 60

/** Cost of one outbound request in tokens. */
const REQUEST_COST = 1

/** Waiting past this fraction of the cap means the limiter is saturated - worth a warn. */
const WARN_WAIT_FRACTION = 0.5

/**
 * Atomic token bucket.
 *
 * Refill, check, reserve and persist happen inside one Lua script, so two replicas racing on the
 * same key are serialised by Redis itself. A read-then-write pair from the client would let both
 * replicas observe the same token and both spend it.
 *
 * The clock comes from Redis TIME, not from the caller, so replicas with skewed clocks still share
 * one timeline.
 *
 * A caller that is granted a delayed slot has already spent its token: the wait is a reservation,
 * not a poll. That keeps each request to exactly one sleep and stops a thundering herd from
 * re-racing on every retry. A caller whose wait would exceed maxWait reserves nothing and is told
 * to give up, so refused callers never consume capacity from callers that will actually wait.
 *
 * Returns the milliseconds to wait before sending (0 = send now), or -1 = refuse.
 */
const ACQUIRE_LUA = `
local key = KEYS[1]
local rate = tonumber(ARGV[1])
local capacity = tonumber(ARGV[2])
local max_wait = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])

local time = redis.call('TIME')
local now = (tonumber(time[1]) * 1000) + math.floor(tonumber(time[2]) / 1000)

local state = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(state[1])
local ts = tonumber(state[2])

if tokens == nil or ts == nil then
	tokens = capacity
	ts = now
end

local elapsed = now - ts
if elapsed < 0 then elapsed = 0 end

tokens = math.min(capacity, tokens + ((elapsed * rate) / 1000))

local wait = 0
local deficit = cost - tokens
if deficit > 0 then
	wait = math.ceil((deficit * 1000) / rate)
end

-- An idle bucket refills to capacity anyway, so letting the key expire loses nothing.
local ttl = math.ceil(((capacity * 1000) / rate) + max_wait + 1000)

-- tostring() is load bearing: Redis truncates a Lua number to an integer when it is passed to a
-- command, which would silently discard the fractional part of the bucket on every write and stop
-- it refilling at sub-token granularity. Write the value as a string and read it back with tonumber.
if wait > max_wait then
	redis.call('HSET', key, 'tokens', tostring(tokens), 'ts', tostring(now))
	redis.call('PEXPIRE', key, ttl)
	return -1
end

redis.call('HSET', key, 'tokens', tostring(tokens - cost), 'ts', tostring(now))
redis.call('PEXPIRE', key, ttl)

return wait
`

/** ioredis attaches commands declared via defineCommand to the instance at runtime. */
type RateLimitedRedis = typeof redis & {
	insisRateLimitAcquire(key: string, rate: string, capacity: string, maxWait: string, cost: string): Promise<number>
}

const client = redis as RateLimitedRedis

client.defineCommand('insisRateLimitAcquire', { numberOfKeys: 1, lua: ACQUIRE_LUA })

function delay(ms: number): Promise<void> {
	return new Promise<void>(resolve => {
		setTimeout(resolve, ms)
	})
}

/**
 * Fails closed. The ceiling exists to protect a third-party system we do not own, so while Redis cannot be asked no
 * request goes out. ioredis waits through a lost connection by itself; only a real failure, such as a Redis without
 * memory, ends up here.
 */
async function askRedis<T>(question: () => Promise<T>): Promise<T> {
	try {
		return await question()
	} catch (error) {
		logger.error({ err: error }, 'scraper.insis_rate_limit_unavailable')
		throw new InSISRateLimitError(RETRY_AFTER_NO_SLOT_SECONDS)
	}
}

function holdBack(ms: number): void {
	if (ms > 0) throw new InSISRateLimitError(Math.ceil(ms / 1000))
}

/**
 * Waits until this process is allowed to send one request to InSIS: at once if the bucket has a token, after a real
 * delay otherwise. Throws InSISRateLimitError, which delays the job, when no request may go out now: InSIS is paused,
 * no token would arrive within the configured cap, or Redis cannot be asked.
 *
 * The single call site is the axios request interceptor in InSISHTTPClientService.
 *
 * @returns whether the caller has to use this slot to test InSIS after a pause, instead of for its own request
 */
export async function acquireInSISRequestSlot(): Promise<boolean> {
	const { requestsPerSecond, burst, maxWaitMs } = Config.insis.rateLimit

	holdBack(await askRedis(() => InSISBreakerService.pausedFor()))

	const waitMs = await askRedis(() =>
		client.insisRateLimitAcquire(BUCKET_KEY, String(requestsPerSecond), String(burst), String(maxWaitMs), String(REQUEST_COST))
	)

	if (waitMs < 0) {
		logger.warn({ max_wait_ms: maxWaitMs, rps: requestsPerSecond }, 'scraper.insis_rate_limit_wait_cap_exceeded')
		throw new InSISRateLimitError(RETRY_AFTER_NO_SLOT_SECONDS)
	}

	if (waitMs > 0) {
		// Never log per-request at info: the catalog job makes thousands of requests.
		if (waitMs >= maxWaitMs * WARN_WAIT_FRACTION) {
			logger.warn({ wait_ms: waitMs, max_wait_ms: maxWaitMs, rps: requestsPerSecond }, 'scraper.insis_rate_limit_long_wait')
		} else {
			logger.debug({ wait_ms: waitMs, rps: requestsPerSecond }, 'scraper.insis_rate_limit_delayed')
		}

		await delay(waitMs)
	}

	// Asked last, because a pause may have begun while this request waited for its token.
	const { waitMs: heldMs, isTest } = await askRedis(() => InSISBreakerService.admit())
	holdBack(heldMs)
	return isTest
}
