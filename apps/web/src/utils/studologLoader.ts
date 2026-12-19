import type { StudologStatsDTO } from '@kreditozrouti/types'
import { shallowReactive } from 'vue'

interface Options {
	fetchStats: (ident: string) => Promise<StudologStatsDTO | null>
	/** Parallel requests. Low, because the API shares one small Studolog quota between all visitors. */
	concurrency?: number
	/** How long to leave the API alone after a failed request. */
	pauseMs?: number
	/** How long a rating may be shown before it is read again. The server itself refreshes a rating about once a week. */
	ttlMs?: number
}

const MAX_ATTEMPTS = 3

/**
 * Ratings for the course list. Most come with the courses; this loads the ones the server has not looked up yet, one
 * course at a time and only for courses somebody is looking at, because each costs a request of Studolog's small quota.
 * Rows ask when they come into view and withdraw when they leave. A failure pauses the queue. Only a broken connection
 * is tried again at once, by the client; a refusal from Studolog never is.
 */
export function createStudologLoader({ fetchStats, concurrency = 2, pauseMs = 30_000, ttlMs = 3_600_000 }: Options) {
	/** Loaded ratings by course code. Null is a course without a rating; a missing key is not loaded yet. */
	const ratings = shallowReactive(new Map<string, StudologStatsDTO | null>())

	const loadedAt = new Map<string, number>()
	const attempts = new Map<string, number>()
	const loading = new Set<string>()
	/** How many places on the page want a course: its row and its opened detail ask separately. */
	const wanted = new Map<string, number>()
	let queue: string[] = []
	let pausedUntil = 0
	let timer: ReturnType<typeof setTimeout> | undefined

	function isFresh(ident: string) {
		const at = loadedAt.get(ident)
		return at !== undefined && Date.now() - at < ttlMs
	}

	function pump() {
		const wait = pausedUntil - Date.now()
		if (wait > 0) {
			if (queue.length > 0) timer ??= setTimeout(resume, wait)
			return
		}
		while (loading.size < concurrency && queue.length > 0) void load(queue.shift()!)
	}

	function resume() {
		timer = undefined
		pump()
	}

	async function load(ident: string) {
		loading.add(ident)
		try {
			ratings.set(ident, await fetchStats(ident))
			loadedAt.set(ident, Date.now())
			attempts.delete(ident)
		} catch {
			pausedUntil = Date.now() + pauseMs
			const tried = (attempts.get(ident) ?? 0) + 1
			attempts.set(ident, tried)
			if (tried < MAX_ATTEMPTS && wanted.has(ident)) queue.push(ident)
		} finally {
			loading.delete(ident)
			pump()
		}
	}

	/** Stores a rating that arrived some other way, so nobody asks for it. */
	function keep(ident: string, stats: StudologStatsDTO | null) {
		ratings.set(ident, stats)
		loadedAt.set(ident, Date.now())
		queue = queue.filter(queued => queued !== ident)
	}

	/** Asks for a rating. `urgent` goes first: the visitor opened that course. Every request is withdrawn with `cancel`. */
	function request(ident: string, urgent = false) {
		wanted.set(ident, (wanted.get(ident) ?? 0) + 1)
		if (isFresh(ident) || loading.has(ident)) return
		if (urgent) queue = [ident, ...queue.filter(queued => queued !== ident)]
		else if (!queue.includes(ident)) queue.push(ident)
		pump()
	}

	/** Withdraws one request. A course leaves the queue once nobody wants it. */
	function cancel(ident: string) {
		const others = (wanted.get(ident) ?? 0) - 1
		if (others > 0) {
			wanted.set(ident, others)
			return
		}
		wanted.delete(ident)
		queue = queue.filter(queued => queued !== ident)
	}

	return { ratings, keep, request, cancel }
}
