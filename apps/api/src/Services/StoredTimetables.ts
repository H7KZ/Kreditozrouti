import { randomBytes } from 'crypto'
import { redis } from '@api/clients'
import { Errors } from '@api/Errors'
import { logger } from '@api/logger'
import { createLimiter, spend } from '@api/Middlewares/RateLimitMiddleware'
import { isRedisBelow } from '@api/Services/redisRoom'
import { visitorKey } from '@api/Utils/visitorAddress'

const TTL_SECONDS = 180 * 24 * 60 * 60 // 180 days

/** Above the level that raises the alert, below the one at which the scraping queues stop. */
const MEMORY_SHARE = 0.85

const storedPerDay = createLimiter('storedPerDay')

/** Timetables and calendars behind a link. Whoever holds the id can read them. */
export const StoredTimetables = {
	/** @returns the id of the link. */
	async store(kind: 'share' | 'ical', value: unknown, ip: string | undefined): Promise<string> {
		const json = JSON.stringify(value)
		if (!(await isRedisBelow(MEMORY_SHARE))) {
			logger.error({ kind }, 'stored_timetables.no_room')
			throw Errors.unavailable()
		}
		await spend(storedPerDay, 'storedPerDay', visitorKey(ip), Math.ceil(Buffer.byteLength(json) / 1024))

		const id = randomBytes(6).toString('base64url') // ~8 URL-safe chars, 48 bits entropy
		await redis.set(`${kind}:${id}`, json, 'EX', TTL_SECONDS)
		return id
	},

	/** Every visit starts the 180 days again. Null when there is no such link. */
	async open(kind: 'share' | 'ical', id: string): Promise<unknown> {
		const json = await redis.get(`${kind}:${id}`)
		if (!json) return null
		await redis.expire(`${kind}:${id}`, TTL_SECONDS)
		return JSON.parse(json)
	}
}
