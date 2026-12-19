import type { ScraperInSISStudyPlanRequestJob } from '@kreditozrouti/types'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISNetworkError, InSISParseError, InSISRateLimitError } from '@scraper/Errors/InSISErrors'
import { recordSilentFailure } from '@scraper/metrics'
import ExtractInSISStudyPlanService from '@scraper/Services/ExtractInSISStudyPlanService'
import { createInSISClient } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'

/**
 * Scrapes a single InSIS study plan page.
 * Extracts plan metadata and course categorizations.
 * A failed request or a page without the required fields is thrown, so BullMQ retries it and the failure shows.
 */
export default async function ScraperRequestInSISStudyPlanJob(data: ScraperInSISStudyPlanRequestJob): Promise<void> {
	const planId = ExtractInSISStudyPlanService.extractIdFromUrl(data.url)
	const client = createInSISClient('study_plan')

	LoggerJobContext.add({
		plan_id: planId,
		request_url: data.url
	})

	const result = await client.get<string>(data.url)

	if (!result.success) {
		if (result.retryAfter !== undefined) throw new InSISRateLimitError(result.retryAfter)
		throw new InSISNetworkError(`HTTP request failed for study plan ${planId} at ${data.url}`)
	}

	const plan = ExtractInSISStudyPlanService.extract(result.data, data.url)

	const missing = [!plan.ident && 'ident', !plan.faculty?.ident && 'faculty', !plan.semester && 'semester', !plan.year && 'year'].filter(Boolean)
	if (missing.length > 0) throw new InSISParseError(`Study plan ${planId} is missing required fields: ${missing.join(', ')}`)

	// A plan published before its courses is possible, so this is counted, not failed. The API keeps the links it has.
	if (!plan.courses) recordSilentFailure('study_plan')

	await QueueService.addStudyPlanResponse(plan)
}
