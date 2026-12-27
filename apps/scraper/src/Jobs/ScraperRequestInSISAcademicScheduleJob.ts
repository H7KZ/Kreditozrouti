import type { ScraperInSISAcademicSchedule, ScraperInSISAcademicScheduleRequestJob } from '@kreditozrouti/types'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISParseError } from '@scraper/Errors/InSISErrors'
import { recordSilentFailure } from '@scraper/metrics'
import ExtractInSISAcademicScheduleService, { CALENDAR_TITLE } from '@scraper/Services/ExtractInSISAcademicScheduleService'
import { createInSISClient, requestError } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'
import { hasTitle } from '@scraper/Utils/HTMLUtils'

function readEvents(html: string) {
	const events = ExtractInSISAcademicScheduleService.extractEvents(html)
	if (events.length === 0 && !hasTitle(html, CALENDAR_TITLE)) throw new InSISParseError('Not a calendar page')
	return events
}

export default async function ScraperRequestInSISAcademicScheduleJob(
	data: ScraperInSISAcademicScheduleRequestJob
): Promise<ScraperInSISAcademicSchedule | null> {
	const client = createInSISClient('harmonogram_period')

	LoggerJobContext.add({
		insis_period_id: data.insis_period_id,
		faculty_ident: data.faculty_ident
	})

	const url = `${Config.insis.harmonogramUrl}?obdobi=${data.insis_period_id}&fakulta=${data.insis_faculty_id}`
	const result = await client.get(url, readEvents)
	if (!result.success) throw requestError(result, `Calendar of period ${data.insis_period_id}`)

	const events = result.data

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
