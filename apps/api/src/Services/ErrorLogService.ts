import type { RecentError } from '@kreditozrouti/types'
import { redis } from '@api/clients'

/** Nothing about a failed request is kept longer, and the list and its counters show no more than this. */
const KEEP_HOURS = 24
const MAX_RECENT_PER_HOUR = 200

const HOUR_MS = 3_600_000
const hourOf = (time: number) => new Date(time).toISOString().slice(0, 13)
const countsKey = (hour: string) => `metrics:errors:count:${hour}`
const recentKey = (hour: string) => `metrics:errors:recent:${hour}`

/** The hours that can still hold something, newest first. */
const keptHours = () => Array.from({ length: KEEP_HOURS + 1 }, (_, index) => hourOf(Date.now() - index * HOUR_MS))

/**
 * Failed requests of the last day, for the operator. Every hour has keys of its own that expire a day after their first entry;
 * one list for everything would live on with each new error.
 */
export const ErrorLogService = {
	async record(error: RecentError): Promise<void> {
		const hour = hourOf(Date.now())
		const ttl = KEEP_HOURS * 3600
		await redis
			.multi()
			.hincrby(countsKey(hour), String(error.status), 1)
			.expire(countsKey(hour), ttl, 'NX')
			.lpush(recentKey(hour), JSON.stringify(error))
			.ltrim(recentKey(hour), 0, MAX_RECENT_PER_HOUR - 1)
			.expire(recentKey(hour), ttl, 'NX')
			.exec()
	},

	/** The newest errors first. */
	async recent(limit: number): Promise<RecentError[]> {
		const lists = await Promise.all(keptHours().map(hour => redis.lrange(recentKey(hour), 0, limit - 1)))
		return lists
			.flat()
			.slice(0, limit)
			.map(entry => JSON.parse(entry) as RecentError)
	},

	/** Errors by status for each of the last 24 hours, oldest first. */
	async hourly(): Promise<{ hour: string; byStatus: Record<string, number> }[]> {
		const hours = keptHours().slice(0, KEEP_HOURS).reverse()
		const counts = await Promise.all(hours.map(hour => redis.hgetall(countsKey(hour))))
		return hours.map((hour, index) => ({
			hour,
			byStatus: Object.fromEntries(Object.entries(counts[index]).map(([status, count]) => [status, Number(count)]))
		}))
	}
}
