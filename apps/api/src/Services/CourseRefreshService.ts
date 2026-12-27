import { mysql } from '@api/clients'
import { LimitName, LIMITS } from '@api/Config/limits'
import { CourseTable } from '@api/Database/types'
import { ApiError, Errors } from '@api/Errors'
import { logger } from '@api/logger'
import { createLimiter, spend } from '@api/Middlewares/RateLimitMiddleware'
import ScraperService from '@api/Services/ScraperService'

const courseLimiter = createLimiter('scrapePerCourse')

const SHARED_LIMITS = ['scrapeByAll', 'scrapeByAllPerDay'] satisfies LimitName[]
const sharedLimiters = SHARED_LIMITS.map(name => ({ name, limiter: createLimiter(name) }))

/** A row this young is as good as a new scrape. */
const isFresh = (scrapedAt: Date | null): scrapedAt is Date => scrapedAt !== null && Date.now() - scrapedAt.getTime() < LIMITS.scrapePerCourse.duration * 1000

async function spendShared(courseId: number): Promise<void> {
	for (const { name, limiter } of sharedLimiters) {
		await spend(limiter, name, 'all').catch((error: unknown) => {
			if (error instanceof ApiError && error.status === 429) logger.warn({ limit: name, course_id: courseId }, 'scrape.refresh_budget_spent')
			throw error
		})
	}
}

/** Refreshes a visitor asked for. The visitor's own limit is checked before, in `scraperRateLimit`. */
export const CourseRefreshService = {
	/**
	 * Queues a scrape of the course and returns the job id. A course scraped a few minutes ago needs none: the status
	 * stream then completes from the stored row.
	 */
	async request(courseId: number): Promise<string> {
		const course = await mysql.selectFrom(CourseTable._table).select(['url', 'last_scraped_at']).where('id', '=', courseId).executeTakeFirst()
		if (!course) throw Errors.notFound('Course not found')
		if (isFresh(course.last_scraped_at)) return `stored:${courseId}`

		await spend(courseLimiter, 'scrapePerCourse', courseId)
		try {
			await spendShared(courseId)
			return await ScraperService.enqueueCourseRefresh(courseId, course.url)
		} catch (error) {
			// Nothing was refreshed, so the course must not count as if it were.
			await courseLimiter.delete(courseId).catch(() => undefined)
			throw error
		}
	},

	/** When the course was scraped and its row last written, if it was scraped only a few minutes ago. */
	async freshRow(courseId: number): Promise<{ scrapedAt: Date; writtenAt: Date } | null> {
		const course = await mysql.selectFrom(CourseTable._table).select(['last_scraped_at', 'updated_at']).where('id', '=', courseId).executeTakeFirst()
		return course && isFresh(course.last_scraped_at) ? { scrapedAt: course.last_scraped_at, writtenAt: course.updated_at } : null
	}
}
