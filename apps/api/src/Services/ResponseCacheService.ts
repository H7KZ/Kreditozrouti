import { redis } from '@api/clients'
import { logger } from '@api/logger'

/** A full scrape updates thousands of courses; scanning every cache key after each one would keep Redis busy for nothing. */
const CACHE_FLUSH_INTERVAL_MS = 10_000
let lastCacheFlush = 0
let pendingCacheFlush: NodeJS.Timeout | null = null

/**
 * Drops the cached responses and facets after a course changed. Runs at once when the last flush is old enough, so a
 * manual refresh sees its result, and at most once per interval during a bulk scrape.
 *
 * Studolog answers have their own prefix and stay: they do not depend on our courses and every lost one costs a request
 * from a small shared quota.
 */
export async function flushResponseCaches(): Promise<void> {
	if (pendingCacheFlush) return

	const wait = lastCacheFlush + CACHE_FLUSH_INTERVAL_MS - Date.now()
	if (wait <= 0) {
		lastCacheFlush = Date.now()
		await deleteResponseCacheKeys()
		return
	}

	pendingCacheFlush = setTimeout(() => {
		pendingCacheFlush = null
		lastCacheFlush = Date.now()
		deleteResponseCacheKeys().catch((err: unknown) => logger.error({ err }, 'scrape.cache_flush_failed'))
	}, wait)
	pendingCacheFlush.unref()
}

async function deleteResponseCacheKeys(): Promise<void> {
	for (const pattern of ['cache:*', 'course:facets:*']) {
		let cursor = '0'
		do {
			const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 500)
			cursor = nextCursor
			if (keys.length > 0) {
				await redis.del(...keys)
			}
		} while (cursor !== '0')
	}
}
