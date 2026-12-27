import type { InSISSemester } from '@kreditozrouti/types'
import { getPeriodsForLastYears } from '@kreditozrouti/core/domain'
import { BulkScrapePriority } from '@kreditozrouti/core/queue'
import { scraper } from '@api/bullmq'
import { mysql } from '@api/clients'
import { StudyPlanCourseIdentTable } from '@api/Database/types'
import { Errors } from '@api/Errors'
import ScrapePeriodService from '@api/Services/ScrapePeriodService'
import ScraperGapSweeperService from '@api/Services/ScraperGapSweeperService'

interface Period {
	semester: InSISSemester | null
	year: number
}

/** Who asked for the scrape. Part of the job name, which is a metric label, so keep it to these two values. */
type ScrapeOrigin = 'Manual' | 'Scheduled'

/**
 * A scheduled run is dropped while the last one still waits, however long InSIS is paused. An operator may ask again with
 * other options, so there only a double click is dropped.
 */
function discoveryDeduplication(job: string, origin: ScrapeOrigin): { id: string; ttl?: number } {
	return { id: `${job}:${origin}Run`, ...(origin === 'Manual' ? { ttl: 30_000 } : {}) }
}

/**
 * Encapsulates all BullMQ job-enqueueing logic for InSIS scraping operations.
 */
export default class ScraperService {
	/**
	 * Enqueues a job to scrape the InSIS course catalog.
	 */
	static async enqueueCatalogScrape(
		options?: { faculties?: string[]; periods?: Period[]; auto_queue_courses?: boolean },
		origin: ScrapeOrigin = 'Manual'
	): Promise<void> {
		const rows = await mysql.selectFrom(StudyPlanCourseIdentTable._table).select('course_ident').distinct().execute()
		const allowedIdents = rows.map(r => r.course_ident)

		if (allowedIdents.length === 0) {
			throw Errors.internal('No course idents in DB: run study plans scrape first before catalog')
		}

		const periods = options?.periods?.length ? options.periods : await ScrapePeriodService.getExpectedPeriods()

		// VŠE has a bounded set of study plan courses (~hundreds), safe for a Redis job payload
		await scraper.queue.request.add(
			`InSIS Catalog Request (${origin})`,
			{
				type: 'InSIS:Catalog',
				faculties: options?.faculties,
				periods,
				auto_queue_courses: options?.auto_queue_courses,
				allowed_idents: allowedIdents,
				report_listing: Boolean(options?.auto_queue_courses) && !options?.faculties?.length
			},
			{
				deduplication: discoveryDeduplication('InSIS:Catalog', origin)
			}
		)
	}

	/**
	 * Enqueues a job to scrape a specific InSIS course page.
	 */
	static async enqueueCourseScrape(url: string): Promise<void> {
		await scraper.queue.request.add(
			'InSIS Course Request (Manual)',
			{
				type: 'InSIS:Course',
				url
			},
			{
				deduplication: {
					id: `InSIS:Course:ManualRun:${url}`,
					ttl: 1000 // 1 second
				}
			}
		)
	}

	/**
	 * Enqueues stored courses that the catalog no longer lists. They are scraped like the ones it lists, after them, and a
	 * course that already waits is not queued twice.
	 */
	static async enqueueUnlistedCourses(courses: { id: number; url: string }[]): Promise<void> {
		await scraper.queue.request.addBulk(
			courses.map(({ id, url }) => ({
				name: 'InSIS Course Request (Unlisted)',
				data: { type: 'InSIS:Course' as const, url },
				opts: { priority: BulkScrapePriority, deduplication: { id: `InSIS:Course:${id}` } }
			}))
		)
	}

	/**
	 * Enqueues a job to scrape the InSIS study plans catalog.
	 */
	static async enqueueStudyPlansScrape(options?: { faculties?: string[]; periods?: Period[] }, origin: ScrapeOrigin = 'Manual'): Promise<void> {
		const periods = options?.periods?.length ? options.periods : getPeriodsForLastYears(4)

		await scraper.queue.request.add(
			`InSIS Study Plans Request (${origin})`,
			{
				type: 'InSIS:StudyPlans',
				faculties: options?.faculties,
				periods,
				auto_queue_study_plans: true
			},
			{
				deduplication: discoveryDeduplication('InSIS:StudyPlans', origin)
			}
		)
	}

	/**
	 * Enqueues the refresh of one course a visitor asked for and returns the job ID. While such a job waits, for example
	 * because InSIS is paused, the same one is returned.
	 *
	 * The stored content hashes are left out on purpose: with them the scraper drops an unchanged page without a
	 * response, and whoever waits on the status stream would never hear that the refresh finished.
	 */
	static async enqueueCourseRefresh(courseId: number, url: string): Promise<string> {
		const job = await scraper.queue.request.add(
			'InSIS Course Request (Manual)',
			{
				type: 'InSIS:Course',
				url
			},
			{
				deduplication: { id: `InSIS:Course:ManualRun:${courseId}` }
			}
		)

		return job.id ?? String(courseId)
	}

	/**
	 * Enqueues a job to scrape InSIS faculty timetable visibility.
	 */
	static async enqueueFacultyTimetablesScrape(): Promise<void> {
		await scraper.queue.request.add(
			'InSIS Faculty Timetables Request (Manual)',
			{
				type: 'InSIS:FacultyTimetables'
			},
			{
				deduplication: {
					id: 'InSIS:FacultyTimetables:ManualRun',
					ttl: 30 * 1000
				}
			}
		)
	}

	/**
	 * Enqueues a job to scrape the InSIS academic schedules (harmonogram).
	 */
	static async enqueueAcademicSchedulesScrape(): Promise<void> {
		await scraper.queue.request.add(
			'InSIS Academic Schedules Request (Manual)',
			{
				type: 'InSIS:AcademicSchedules'
			},
			{
				deduplication: {
					id: 'InSIS:AcademicSchedules:ManualRun',
					ttl: 30 * 1000
				}
			}
		)
	}

	/**
	 * Enqueues a job to scrape a specific InSIS study plan page.
	 */
	static async enqueueStudyPlanScrape(url: string): Promise<void> {
		await scraper.queue.request.add(
			'InSIS Study Plan Request (Manual)',
			{
				type: 'InSIS:StudyPlan',
				url
			},
			{
				deduplication: {
					id: `InSIS:StudyPlan:ManualRun:${url}`,
					ttl: 1000 // 1 second
				}
			}
		)
	}

	/**
	 * Finds study plan courses without a row for each expected period and enqueues a catalog scrape limited to them.
	 * Returns the count of idents looked for; most of them are usually courses not taught in the period.
	 */
	static async sweepMissingCourses(): Promise<{ missing: number }> {
		let missing = 0

		for (const period of await ScrapePeriodService.getExpectedPeriods()) {
			const missingIdents = await ScraperGapSweeperService.getMissingIdents(period)
			if (missingIdents.length === 0) continue
			missing += missingIdents.length

			await scraper.queue.request.add(
				'InSIS Catalog Request (Gap Sweep)',
				{
					type: 'InSIS:Catalog',
					periods: [period],
					allowed_idents: missingIdents,
					auto_queue_courses: true
				},
				{
					// Holds until the job is done, so sweeps do not pile up while InSIS is paused.
					deduplication: { id: `InSIS:Catalog:GapSweep:${period.semester}:${period.year}` }
				}
			)
		}

		return { missing }
	}

	/**
	 * Re-enqueues failed jobs of the given types from both queues:
	 *
	 * - Request queue failures: removed and re-added as fresh jobs (scraper re-fetches the page).
	 * - Response queue failures: retried in place via `job.retry()`: the data is already valid,
	 *   only the DB write failed (e.g. deadlock), so no re-scrape is needed.
	 *
	 * Returns the count of jobs retried per type.
	 */
	static async retryFailedScrapes(types: ('InSIS:Course' | 'InSIS:StudyPlan')[]): Promise<Record<string, number>> {
		const counts: Record<string, number> = {}
		for (const type of types) counts[type] = 0

		const typeSet = new Set<string>(types)

		// Snapshot both failed sets up front: removing jobs mid-pagination shifts indices.
		const [failedRequests, failedResponses] = await Promise.all([
			scraper.queue.request.getJobs(['failed'], 0, 5000),
			scraper.queue.response.getJobs(['failed'], 0, 5000)
		])

		for (const job of failedRequests) {
			if (!job) continue
			const data = job.data

			if (!data || !typeSet.has(data.type)) continue

			if (data.type === 'InSIS:Course') {
				await scraper.queue.request.add(
					'InSIS Course Request (Retry)',
					{ type: 'InSIS:Course', url: data.url, content_hash_cs: data.content_hash_cs ?? null, content_hash_en: data.content_hash_en ?? null },
					{ priority: BulkScrapePriority, deduplication: { id: `InSIS:Course:Retry:${data.url}` } }
				)
			} else if (data.type === 'InSIS:StudyPlan') {
				await scraper.queue.request.add(
					'InSIS Study Plan Request (Retry)',
					{ type: 'InSIS:StudyPlan', url: data.url },
					{ priority: BulkScrapePriority, deduplication: { id: `InSIS:StudyPlan:Retry:${data.url}` } }
				)
			}

			await job.remove()
			counts[data.type]++
		}

		for (const job of failedResponses) {
			if (!job) continue
			const data = job.data

			if (!data || !typeSet.has(data.type)) continue

			await job.retry('failed', { resetAttemptsMade: true })
			counts[data.type]++
		}

		return counts
	}
}
