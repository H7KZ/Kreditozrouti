import type { ScraperInSISStudyPlan, ScraperInSISStudyPlanRequestJob } from '@kreditozrouti/types'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISParseError } from '@scraper/Errors/InSISErrors'
import { recordSilentFailure } from '@scraper/metrics'
import ExtractInSISStudyPlanService from '@scraper/Services/ExtractInSISStudyPlanService'
import { createInSISClient, requestError } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'

function readPlan(html: string, url: string): ScraperInSISStudyPlan {
	const plan = ExtractInSISStudyPlanService.extract(html, url)
	const missing = [
		!plan.ident && 'ident',
		!plan.faculty?.ident && 'faculty',
		!plan.semester && 'semester',
		!plan.year && 'year',
		!plan.mode_of_study && 'mode of study'
	].filter(Boolean)
	if (missing.length > 0) throw new InSISParseError(`Study plan ${url} is missing required fields: ${missing.join(', ')}`)
	return plan
}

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

	const result = await client.get(data.url, html => readPlan(html, data.url))
	if (!result.success) throw requestError(result, `Study plan ${planId}`)

	const plan = result.data

	// A plan published before its courses is possible, so this is counted, not failed. The API keeps the links it has.
	if (!plan.courses) recordSilentFailure('study_plan')

	await QueueService.addStudyPlanResponse(plan)
}
