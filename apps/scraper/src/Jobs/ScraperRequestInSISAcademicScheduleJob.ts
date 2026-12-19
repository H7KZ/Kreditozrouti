import type { ScraperInSISAcademicSchedule, ScraperInSISAcademicScheduleRequestJob } from '@kreditozrouti/types'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISNetworkError, InSISRateLimitError } from '@scraper/Errors/InSISErrors'
import { recordSilentFailure } from '@scraper/metrics'
import ExtractInSISAcademicScheduleService from '@scraper/Services/ExtractInSISAcademicScheduleService'
import { createInSISClient } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'

export default async function ScraperRequestInSISAcademicScheduleJob(
	data: ScraperInSISAcademicScheduleRequestJob
): Promise<ScraperInSISAcademicSchedule | null> {
	const client = createInSISClient('harmonogram_period')

	LoggerJobContext.add({
		insis_period_id: data.insis_period_id,
		faculty_ident: data.faculty_ident
	})

	const url = `${Config.insis.harmonogramUrl}?obdobi=${data.insis_period_id}&fakulta=${data.insis_faculty_id}`
	const result = await client.get<string>(url)

	if (!result.success) {
		if (result.retryAfter !== undefined) throw new InSISRateLimitError(result.retryAfter)
		throw new InSISNetworkError(`Calendar of period ${data.insis_period_id} could not be fetched (HTTP ${result.status ?? 'none'})`)
	}

	const events = ExtractInSISAcademicScheduleService.extractEvents(result.data)

	// The API replaces the stored events, and the registration dates in them drive the daily scrape, so an empty page is never sent.
	if (events.length === 0) {
		LoggerJobContext.add({ warning: 'No events found, stored calendar kept' })
		recordSilentFailure('academic_schedule')
		return null
	}

	const schedule: ScraperInSISAcademicSchedule = {
		insis_period_id: data.insis_period_id,
		faculty_ident: data.faculty_ident,
		semester: data.semester,
		year: data.year,
		level: data.level,
		starts_at: data.starts_at,
		ends_at: data.ends_at,
		events
	}

	await QueueService.addAcademicScheduleResponse(schedule)

	return schedule
}
