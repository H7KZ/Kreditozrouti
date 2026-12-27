import type { ScraperInSISFacultyTimetables, ScraperInSISFacultyTimetablesRequestJob } from '@kreditozrouti/types'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISParseError } from '@scraper/Errors/InSISErrors'
import ExtractInSISFacultyTimetableService from '@scraper/Services/ExtractInSISFacultyTimetableService'
import { createInSISClient, requestError } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'

function readFaculties(html: string) {
	const faculties = ExtractInSISFacultyTimetableService.extractFaculties(html)
	if (faculties.length === 0) throw new InSISParseError('Timetable index lists no faculties')
	return faculties
}

export default async function ScraperRequestInSISFacultyTimetablesJob(_data: ScraperInSISFacultyTimetablesRequestJob): Promise<ScraperInSISFacultyTimetables> {
	const client = createInSISClient('rozvrhy')

	const result = await client.get(Config.insis.rozvrhyViewUrl, readFaculties)
	if (!result.success) throw requestError(result, 'Faculty timetable index')

	const faculties = result.data

	LoggerJobContext.add({ faculties_count: faculties.length })

	const data: ScraperInSISFacultyTimetables = { faculties_count: faculties.length }

	await QueueService.queueFacultyTimetableRequests(faculties)

	await QueueService.addFacultyTimetablesResponse(data)

	return data
}
