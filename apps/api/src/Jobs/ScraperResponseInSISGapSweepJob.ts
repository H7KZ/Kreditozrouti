import LoggerJobContext from '@api/Context/LoggerJobContext'
import { linkMissingCourses } from '@api/Jobs/ScraperResponseInSISStudyPlanJob'
import { flushResponseCachesInBackground } from '@api/Services/ResponseCacheService'
import ScraperService from '@api/Services/ScraperService'

/** Closes the gaps in the catalog: links that only our tables miss are added here, missing courses are asked for. */
export default async function ScraperResponseInSISGapSweepJob(): Promise<void> {
	const linked = await linkMissingCourses()
	LoggerJobContext.add({ linked_count: linked })
	if (linked > 0) flushResponseCachesInBackground()

	const { missing } = await ScraperService.sweepMissingCourses()
	LoggerJobContext.add({ missing_count: missing })
}
