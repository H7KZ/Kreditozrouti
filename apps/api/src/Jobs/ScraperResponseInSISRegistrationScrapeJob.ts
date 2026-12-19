import type { ScraperInSISRegistrationScrapeResponseJob } from '@kreditozrouti/types'
import LoggerJobContext from '@api/Context/LoggerJobContext'
import ScrapePeriodService from '@api/Services/ScrapePeriodService'
import ScraperService from '@api/Services/ScraperService'

/** Daily check that queues the full scrape only while a course registration is near. */
export default async function ScraperResponseInSISRegistrationScrapeJob(data: ScraperInSISRegistrationScrapeResponseJob): Promise<void> {
	const periods = await ScrapePeriodService.getOpenPeriods()

	LoggerJobContext.add({ target: data.target, open_periods: periods.map(p => `${p.semester} ${p.year}`) })

	if (periods.length === 0) return

	if (data.target === 'study_plans') {
		await ScraperService.enqueueStudyPlansScrape({}, 'Scheduled')
	} else {
		await ScraperService.enqueueCatalogScrape({ periods, auto_queue_courses: true }, 'Scheduled')
	}
}
