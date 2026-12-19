import type { StudologStatsDTO } from '@kreditozrouti/types'
import { RateLimiterRedis } from 'rate-limiter-flexible'
import * as z from 'zod'
import { redis } from '@api/clients'
import Config from '@api/Config/Config'
import { Errors } from '@api/Errors'
import { logger } from '@api/logger'
import { StudologRatingStore } from '@api/Services/StudologRatingStore'

const STUDOLOG_API_URL = 'https://api.studolog.cz/api/v1'
const STUDOLOG_TIMEOUT_MS = 3000
const STUDOLOG_PAUSE_SECONDS = 30

/** Studolog allows 60 requests a minute per key; the margin covers the edge between their window and ours. */
const STUDOLOG_REQUESTS_PER_MINUTE = 50

/** International Week reuses one ident for a different topic each run, so its rating describes another course. */
/** Answers about the course we asked for. Anything else says that Studolog as a whole cannot be asked now. */
const REFUSES_ONE_COURSE = [400, 410, 414, 422]

const ROTATING_SUBJECT_PREFIX = 'International Week'

const StudologStatsSchema = z.object({
	name: z.string().optional(),
	score: z.number().nullable(),
	difficulty: z.string().max(64).nullable()
})

/** Shared through Redis, because every API replica spends the same key's quota. Blocking it pauses all of them. */
const quota = new RateLimiterRedis({ storeClient: redis, keyPrefix: 'studolog:quota', points: STUDOLOG_REQUESTS_PER_MINUTE, duration: 60 })
const QUOTA_KEY = 'all'

async function failed(ident: string, details: Record<string, unknown>, pauseSeconds: number) {
	logger.warn({ ...details, ident, pause_seconds: pauseSeconds }, 'studolog.stats_failed')
	await StudologRatingStore.markFailed(ident)
	if (pauseSeconds > 0) await quota.block(QUOTA_KEY, pauseSeconds).catch(() => undefined)

	return Errors.rateLimited('Studolog is unavailable')
}

/** Null when the subject is unknown, unrated, or rotating. */
async function lookUp(ident: string): Promise<StudologStatsDTO | null> {
	await quota.consume(QUOTA_KEY).catch(() => {
		throw Errors.rateLimited('Studolog is unavailable')
	})

	const response = await fetch(`${STUDOLOG_API_URL}/subjects/${encodeURIComponent(ident)}/stats`, {
		headers: { Authorization: `Bearer ${Config.studolog.apiKey}` },
		signal: AbortSignal.timeout(STUDOLOG_TIMEOUT_MS)
	}).catch(async (error: unknown) => {
		throw await failed(ident, { err: error }, STUDOLOG_PAUSE_SECONDS)
	})

	if (response.status === 404) return null
	if (!response.ok) {
		const pause = REFUSES_ONE_COURSE.includes(response.status) ? 0 : Number(response.headers.get('Retry-After')) || STUDOLOG_PAUSE_SECONDS
		throw await failed(ident, { status: response.status }, pause)
	}

	const parsed = StudologStatsSchema.safeParse(await response.json().catch(() => null))
	if (!parsed.success) throw await failed(ident, { issues: parsed.error.issues }, 0)

	const { name, score, difficulty } = parsed.data
	if (name?.startsWith(ROTATING_SUBJECT_PREFIX)) return null
	if (score === null && difficulty === null) return null

	return { score, difficulty }
}

/**
 * Service for the student ratings Studolog publishes per course ident. A background job keeps a copy of them all; a
 * course it has not reached yet is looked up when somebody opens it.
 * A failed lookup answers 429, which is not cached, so a blip cannot hide ratings for the length of the response cache.
 * When Studolog is limited or down, it also pauses every lookup; when only the one answer is unusable, the rest go on.
 */
const StudologService = {
	/** Null when no key is configured or the subject has no rating. */
	async getStats(ident: string): Promise<StudologStatsDTO | null> {
		const known = await StudologService.getKnownStats([ident])
		const [stats] = known.values()
		return stats === undefined ? StudologService.refresh(ident) : stats
	},

	/** Looks a rating up and keeps it. Throws 429 when Studolog cannot be asked now. */
	async refresh(ident: string): Promise<StudologStatsDTO | null> {
		const stats = await lookUp(ident)
		await StudologRatingStore.save(ident, stats)
		return stats
	},

	/** Ratings we can show without asking Studolog. Null is a course without one; a missing key was never looked up. */
	async getKnownStats(idents: string[]): Promise<Map<string, StudologStatsDTO | null>> {
		if (!Config.studolog.apiKey) return new Map(idents.map(ident => [ident, null]))
		return StudologRatingStore.find(idents)
	}
}

export default StudologService
