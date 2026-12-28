import { RequestHandler } from 'express'
import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from 'rate-limiter-flexible'
import { redis } from '@api/clients'
import { LimitName, LimitPolicy, LIMITS } from '@api/Config/limits'
import { Errors } from '@api/Errors'
import { parseCourseId } from '@api/Utils/courseId'
import { visitorKey } from '@api/Utils/visitorAddress'

/** Of the counters alone: stored timetables and calendars are read by an id from the address, under prefixes of their own. */
const KEY_PREFIX = 'limit'

/** `consume` rejects with a `RateLimiterRes` when the limit is reached, and with an error when a policy refuses without Redis. */
export function createLimiter(name: LimitName): RateLimiterRedis {
	const { points, duration, withoutRedis }: LimitPolicy = LIMITS[name]
	const options = { keyPrefix: `${KEY_PREFIX}:${name}`, points, duration }
	return new RateLimiterRedis({
		...options,
		storeClient: redis,
		rejectIfRedisNotReady: true,
		insuranceLimiter: withoutRedis === 'count-here' ? new RateLimiterMemory(options) : undefined
	})
}

/** Counts the request, or as many points as it costs, or throws the answer that refuses it. */
export async function spend(limiter: RateLimiterRedis, name: LimitName, key: string | number, points = 1): Promise<void> {
	const { message, code }: LimitPolicy = LIMITS[name]
	await limiter.consume(key, points).catch((reached: unknown) => {
		if (!(reached instanceof RateLimiterRes)) throw Errors.unavailable()
		throw Errors.rateLimited(message, undefined, { code, retryAfterSeconds: Math.ceil(reached.msBeforeNext / 1000) })
	})
}

function perVisitor(name: LimitName): RequestHandler {
	const limiter = createLimiter(name)
	return async (req, _res, next) => {
		await spend(limiter, name, visitorKey(req.ip))
		next()
	}
}

export const icalRateLimit = perVisitor('ical')
export const shareRateLimit = perVisitor('share')
export const storedReadRateLimit = perVisitor('storedRead')
export const optimizeRateLimit = perVisitor('optimize')
export const studologRateLimit = perVisitor('studolog')
export const scrapeStatusRateLimit = perVisitor('scrapeStatus')
export const bugReportRateLimit = perVisitor('bugReport')

/**
 * An address that names no course costs nothing. The limits per course and of all visitors together follow in
 * `CourseRefreshService`, so that somebody over their own limit does not use them up for others.
 */
export function scraperRateLimit(): RequestHandler {
	const visitors = createLimiter('scrape')
	return async (req, _res, next) => {
		parseCourseId(req)
		await spend(visitors, 'scrape', visitorKey(req.ip))
		next()
	}
}
