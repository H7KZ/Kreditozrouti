import Redis from 'ioredis'
import Config from '@api/Config/Config'
import { logger } from '@api/logger'

/** Longest a request waits for one Redis command. Whatever Redis holds for a request is a cache, a counter or refused cleanly. */
const COMMAND_TIMEOUT_MS = 300
/** A connection this long without an expected answer is replaced, so a half-open one does not cost every request the timeout. */
const SOCKET_TIMEOUT_MS = 2000

function logConnection(client: Redis, name: string): Redis {
	client.on('error', (err: Error) => logger.warn({ err, client: name }, 'redis.connection_error'))
	client.on('ready', () => logger.info({ client: name }, 'redis.ready'))
	return client
}

export function createRequestRedis(): Redis {
	return logConnection(
		new Redis(Config.redis.uri, {
			password: Config.redis.password,
			commandTimeout: COMMAND_TIMEOUT_MS,
			socketTimeout: SOCKET_TIMEOUT_MS,
			// Nothing waits for a connection to come back, neither new commands nor the ones it broke under.
			enableOfflineQueue: false,
			maxRetriesPerRequest: 0
		}),
		'request'
	)
}

/** For everything that answers a request. Every command settles within `COMMAND_TIMEOUT_MS`; `isRedisUnavailable` tells an outage from a mistake. */
export const redis = createRequestRedis()

/**
 * For BullMQ and for jobs, which must wait for Redis instead of giving up halfway. BullMQ requires `maxRetriesPerRequest: null`,
 * so a command waits for as long as Redis is away: never await this client in a request.
 */
export const queueRedis = logConnection(new Redis(Config.redis.uri, { password: Config.redis.password, maxRetriesPerRequest: null }), 'queue')

/** A dedicated connection for pub/sub. It subscribes again by itself after an outage. */
export function createRedisSubscriber(): Redis {
	return logConnection(queueRedis.duplicate(), 'subscriber')
}
