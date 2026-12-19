import LoggerJobContext from '@api/Context/LoggerJobContext'
import ScraperService from '@api/Services/ScraperService'

export default async function ScraperResponseInSISGapSweepJob(): Promise<void> {
	const { missing } = await ScraperService.sweepMissingCourses()
	LoggerJobContext.add({ missing_count: missing })
}
