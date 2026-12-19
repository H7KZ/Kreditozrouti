import type { StudologStatsDTO } from '@kreditozrouti/types'
import { shallowReactive } from 'vue'

interface Options {
	fetchStats: (ident: string) => Promise<StudologStatsDTO | null>
	/** Parallel requests. Low, because the API shares one small Studolog quota between all visitors. */
	concurrency?: number
	/** How long to leave the API alone after a failed request. */
	pauseMs?: number
	/** How long a rating may be shown before it is read again. Matches Studolog's `Cache-Control`. */
	ttlMs?: number
}

const MAX_ATTEMPTS = 3

/**
 * Loads Studolog ratings one course at a time, only for courses somebody is looking at.
 * Studolog has no bulk endpoint and does not allow bulk reading, so rows ask when they come into view and withdraw when
 * they leave; a failure pauses the queue instead of retrying at once.
 */
export function createStudologLoader({ fetchStats, concurrency = 2, pauseMs = 30_000, ttlMs = 300_000 }: Options) {
	/** Loaded ratings by course code. Null is a course without a rating; a missing key is not loaded yet. */
	const ratings = shallowReactive(new Map<string, StudologStatsDTO | null>())

	const loadedAt = new Map<string, number>()
	const attempts = new Map<string, number>()
	const loading = new Set<string>()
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
			if (tried < MAX_ATTEMPTS) queue.push(ident)
		} finally {
			loading.delete(ident)
			pump()
		}
	}

	/** Asks for a rating. `urgent` goes first: the visitor opened that course. */
	function request(ident: string, urgent = false) {
		if (isFresh(ident) || loading.has(ident)) return
		queue = queue.filter(queued => queued !== ident)
		if (urgent) queue.unshift(ident)
		else queue.push(ident)
		pump()
	}

	/** Withdraws a request that has not started. */
	function cancel(ident: string) {
		queue = queue.filter(queued => queued !== ident)
	}

	return { ratings, request, cancel }
}
