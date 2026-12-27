import type { ScraperInSISFacultyTimetable, ScraperInSISFacultyTimetableRequestJob } from '@kreditozrouti/types'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISParseError } from '@scraper/Errors/InSISErrors'
import { recordSilentFailure } from '@scraper/metrics'
import ExtractInSISFacultyTimetableService from '@scraper/Services/ExtractInSISFacultyTimetableService'
import { createInSISClient, requestError } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'
import { hasTitle } from '@scraper/Utils/HTMLUtils'

function readTimetable(html: string) {
	const timetable = ExtractInSISFacultyTimetableService.extractFacultyTimetable(html)
	if (!timetable.ident && !hasTitle(html, 'Zobrazení a tisk rozvrhů')) throw new InSISParseError('Not a timetable page')
	return timetable
}

export default async function ScraperRequestInSISFacultyTimetableJob(
	data: ScraperInSISFacultyTimetableRequestJob
): Promise<ScraperInSISFacultyTimetable | null> {
	const client = createInSISClient('rozvrhy_faculty')

	LoggerJobContext.add({ f_id: data.f_id, faculty_name: data.name })

	const url = `${Config.insis.rozvrhyViewUrl}?konf=1;f=${data.f_id}`
	const result = await client.get(url, readTimetable)
	if (!result.success) throw requestError(result, `Timetable page of faculty ${data.f_id}`)

	const { ident, max_year } = result.data

	if (!ident) {
		LoggerJobContext.add({ warning: 'No faculty ident found in timetable page' })
		recordSilentFailure('faculty_timetable')
		return null
	}

	const is_schedule_publicly_visible = ExtractInSISFacultyTimetableService.isPubliclyVisible(max_year)

	const timetable: ScraperInSISFacultyTimetable = { ident, is_schedule_publicly_visible }

	LoggerJobContext.add({ ident, max_year, is_schedule_publicly_visible })

	await QueueService.addFacultyTimetableResponse(timetable)

	return timetable
}
