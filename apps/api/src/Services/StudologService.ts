import type { StudologShare } from '@api/Services/StudologQuota'
import type { StudologStatsDTO } from '@kreditozrouti/types'
import * as z from 'zod'
import Config from '@api/Config/Config'
import { Errors } from '@api/Errors'
import { logger } from '@api/logger'
import { recordStudologResponse } from '@api/metrics'
import { StudologQuota } from '@api/Services/StudologQuota'
import { StudologRatingStore } from '@api/Services/StudologRatingStore'

const STUDOLOG_API_URL = 'https://api.studolog.cz/api/v1'
const STUDOLOG_TIMEOUT_MS = 3000
const STUDOLOG_PAUSE_SECONDS = 30

/** A refused key is not accepted a minute later; somebody has to look at it. */
const STUDOLOG_REFUSED_PAUSE_SECONDS = 3600

/** So many answers in a row that say nothing usable about their course are a fault of Studolog, not of the courses. */
const UNUSABLE_BEFORE_PAUSE = 3

/** Answers about the course we asked for. Anything else says that Studolog as a whole cannot be asked now. */
const REFUSES_ONE_COURSE = [400, 410, 414, 422]

/** International Week reuses one ident for a different topic each run, so its rating describes another course. */
const ROTATING_SUBJECT_PREFIX = 'International Week'

const StudologStatsSchema = z.object({
	name: z.string().optional(),
	score: z.number().min(1).max(5).nullable(),
	difficulty: z.string().max(64).nullable()
})

/** How long Studolog wants no requests, at least the time that suits the kind of failure. */
function pauseSeconds(response: Response): number {
	if (REFUSES_ONE_COURSE.includes(response.status)) return 0

	const header = response.headers.get('Retry-After') ?? ''
	const asked = /^\d+$/.test(header) ? Number(header) : (new Date(header).getTime() - Date.now()) / 1000
	const least = [401, 403].includes(response.status) ? STUDOLOG_REFUSED_PAUSE_SECONDS : 0
	return Math.max(asked > 0 ? asked : STUDOLOG_PAUSE_SECONDS, least)
}

/** Since the last usable answer. Each replica counts its own. */
let unusableInARow = 0

/** `seconds` is how long nobody asks; with 0 only this course is left out, unless too many before it failed the same way. */
async function failed(ident: string, details: Record<string, unknown>, seconds: number) {
	const isOneCourse = seconds === 0 && ++unusableInARow < UNUSABLE_BEFORE_PAUSE
	const pause = isOneCourse ? 0 : seconds || STUDOLOG_PAUSE_SECONDS
	logger.warn({ ...details, ident, pause_seconds: pause }, 'studolog.stats_failed')
	// Without Redis neither can be written down. The caller still has to hear that Studolog cannot be asked now.
	if (pause > 0) await StudologQuota.pause(pause).catch(() => undefined)
	await StudologRatingStore.markFailed(ident).catch(() => undefined)

	return Errors.rateLimited('Studolog is unavailable')
}

/** Null when the subject is unknown, unrated, or rotating. */
async function lookUp(ident: string, share: StudologShare): Promise<StudologStatsDTO | null> {
	const mayAsk = await StudologQuota.take(share).catch(() => {
		// Uncounted requests could break the agreement with Studolog.
		throw Errors.unavailable()
	})
	if (!mayAsk) throw Errors.rateLimited('Studolog is unavailable')

	const response = await fetch(`${STUDOLOG_API_URL}/subjects/${encodeURIComponent(ident)}/stats`, {
		headers: { Authorization: `Bearer ${Config.studolog.apiKey}` },
		// Followed redirects would not be counted.
		redirect: 'error',
		signal: AbortSignal.timeout(STUDOLOG_TIMEOUT_MS)
	}).catch(async (error: unknown) => {
		throw await failed(ident, { err: error }, STUDOLOG_PAUSE_SECONDS)
	})

	recordStudologResponse(response.status)
	if (response.status === 404) {
		// A course does not lose its rating overnight. If it is really gone, the old one ends after a week.
		const [known] = (await StudologRatingStore.find([ident])).values()
		if (known) throw await failed(ident, { status: 404 }, 0)
		return null
	}
	if (!response.ok) throw await failed(ident, { status: response.status }, pauseSeconds(response))

	const parsed = StudologStatsSchema.safeParse(await response.json().catch(() => null))
	if (!parsed.success) throw await failed(ident, { issues: parsed.error.issues }, 0)

	unusableInARow = 0

	const { name, score, difficulty } = parsed.data
	if (name?.startsWith(ROTATING_SUBJECT_PREFIX)) return null
	if (score === null && difficulty === null) return null

	return { score, difficulty }
}

/**
 * Service for the student ratings Studolog publishes per course ident. A background job keeps a copy of them all; a
 * course it has not reached yet is looked up when somebody opens it.
 * A failed lookup answers 429, which is not cached, so a blip cannot hide ratings for the length of the response cache.
 * When Studolog is limited or down, it also pauses every lookup; when only the one answer is unusable, the rest go on, until
 * several in a row are.
 */
const StudologService = {
	/** For a visitor. Null when no key is configured, the subject has no rating, or we have no such course. */
	async getStats(ident: string): Promise<StudologStatsDTO | null> {
		const known = await StudologService.getKnownStats([ident])
		const [stats] = known.values()
		if (stats !== undefined) return stats
		return (await StudologRatingStore.isCourse(ident)) ? StudologService.refresh(ident, 'visitors') : null
	},

	/** Looks a rating up and keeps it. Throws 429 when Studolog cannot be asked now, 503 when Redis cannot count the request. */
	async refresh(ident: string, share: StudologShare): Promise<StudologStatsDTO | null> {
		const stats = await lookUp(ident, share)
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
