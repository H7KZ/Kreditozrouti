import type { CourseUpdate } from '@api/Services/CourseUpdatesService'
import { queueRedis as redis } from '@api/clients'
import { logger } from '@api/logger'
import { catalogDroppedAt, dropCatalogAnswers } from '@api/Services/answerCache'

/** A full scrape updates thousands of courses; scanning every cache key after each one would keep Redis busy for nothing. */
const CACHE_FLUSH_INTERVAL_MS = 10_000

/** A row says when it was written, which is a little before others can read it. */
const COMMIT_MARGIN_MS = 5000

let lastFlush = 0
let scheduled: { done: Promise<void>; startNow: () => void } | null = null
const running = new Set<Promise<void>>()

const msUntilNextFlush = () => Math.max(0, lastFlush + CACHE_FLUSH_INTERVAL_MS - Date.now())

/**
 * Drops the cached answers after a course or study plan changed, at once or when the interval since the last flush is over.
 *
 * @returns Resolves when every answer computed before the call is gone and none of them can be stored any more. A flush
 * that already runs may have passed some keys, so a call during it waits for the next one.
 */
export function flushResponseCaches(): Promise<void> {
	scheduled ??= scheduleFlush(msUntilNextFlush())
	return scheduled.done
}

/**
 * Makes sure that no cached answer is older than a change that is already in the database. Its own flush may still wait for
 * the interval, on another replica. Once a flush has passed the change, this does nothing.
 */
export async function flushAnswersBefore(changedAt: Date): Promise<void> {
	if ((await catalogDroppedAt()) < changedAt.getTime() + COMMIT_MARGIN_MS) await flushResponseCaches()
}

/** Drops the cached answers without making the caller wait. */
export function flushResponseCachesInBackground(): void {
	runInBackground(flushResponseCaches())
}

/**
 * Tells whoever waits for the course that it changed, once no cached answer can show the old one: the page reloads the
 * course as soon as it hears this.
 *
 * Returns before that when the flush has to wait for its interval, because a full scrape would stand still otherwise. When
 * the flush is due, the caller waits and a failure reaches it, so the job is repeated.
 */
export async function publishCourseUpdate(update: CourseUpdate): Promise<void> {
	const flushIsDue = msUntilNextFlush() === 0
	const published = flushResponseCaches().then(async () => {
		await redis.publish(`course:updated:${update.courseId}`, JSON.stringify({ updatedAt: new Date().toISOString(), ...update }))
	})

	if (flushIsDue) await published
	else runInBackground(published)
}

/** Before the process ends: runs the flush that still waits for its interval, with the messages that wait for it. */
export async function finishCacheFlushes(): Promise<void> {
	scheduled?.startNow()
	await Promise.all(running)
}

function runInBackground(work: Promise<void>): void {
	const settled = work.catch((err: unknown) => logger.error({ err }, 'scrape.cache_flush_failed')).finally(() => running.delete(settled))
	running.add(settled)
}

function scheduleFlush(wait: number) {
	let startNow: () => void = () => undefined
	const started = new Promise<void>(resolve => {
		const timer = setTimeout(resolve, wait)
		timer.unref()
		startNow = resolve
	})
	const done = started.then(() => {
		scheduled = null
		lastFlush = Date.now()
		return dropCatalogAnswers()
	})
	return { done, startNow }
}
