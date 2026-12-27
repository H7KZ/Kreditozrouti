import { randomUUID } from 'node:crypto'
import { redis } from '@api/clients'

/**
 * Requests in any 60 seconds, by who needs them. Studolog agreed to 60 a minute for our key; the ten we do not use cover
 * the time a request is on its way. Each share is counted by itself, so visitors never take what the refresh needs.
 */
export const STUDOLOG_SHARES = { visitors: 40, refresh: 10 } as const

export type StudologShare = keyof typeof STUDOLOG_SHARES

const WINDOW_MS = 60_000
const PAUSE_KEY = 'studolog:paused'
const LONGEST_PAUSE_SECONDS = 7 * 86_400

/** What we may ask of Studolog, shared through Redis because every API replica uses the same key. */
export const StudologQuota = {
	/** False when the share is used up or Studolog is left alone. Rejects when Redis does not answer. */
	async take(share: StudologShare): Promise<boolean> {
		if ((await redis.pttl(PAUSE_KEY)) > 0) return false

		// The times of the last requests, not a counter: a counter that starts anew lets twice as many through at its edge.
		const key = `studolog:requests:${share}`
		const now = Date.now()
		const request = `${now}:${randomUUID()}`
		const results = await redis
			.multi()
			.zremrangebyscore(key, 0, now - WINDOW_MS)
			.zadd(key, now, request)
			.zcard(key)
			.pexpire(key, WINDOW_MS)
			.exec()
		if (Number(results?.[2]?.[1]) <= STUDOLOG_SHARES[share]) return true

		await redis.zrem(key, request)
		return false
	},

	/** Nobody asks for this long. Leaves the counts alone, and never cuts a longer pause. */
	async pause(seconds: number): Promise<void> {
		const ms = Math.ceil(Math.min(seconds, LONGEST_PAUSE_SECONDS) * 1000)
		if ((await redis.pttl(PAUSE_KEY)) < ms) await redis.set(PAUSE_KEY, '1', 'PX', ms)
	}
}
