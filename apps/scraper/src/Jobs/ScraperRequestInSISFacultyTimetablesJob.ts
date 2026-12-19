import type { ScraperInSISFacultyTimetables, ScraperInSISFacultyTimetablesRequestJob } from '@kreditozrouti/types'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISNetworkError, InSISParseError, InSISRateLimitError } from '@scraper/Errors/InSISErrors'
import ExtractInSISFacultyTimetableService from '@scraper/Services/ExtractInSISFacultyTimetableService'
import { createInSISClient } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'

export default async function ScraperRequestInSISFacultyTimetablesJob(_data: ScraperInSISFacultyTimetablesRequestJob): Promise<ScraperInSISFacultyTimetables> {
	const client = createInSISClient('rozvrhy')

	const result = await client.get<string>(Config.insis.rozvrhyViewUrl)

	if (!result.success) {
		if (result.retryAfter !== undefined) throw new InSISRateLimitError(result.retryAfter)
		throw new InSISNetworkError(`Faculty timetable index could not be fetched (HTTP ${result.status ?? 'none'})`)
	}

	const faculties = ExtractInSISFacultyTimetableService.extractFaculties(result.data)

	if (faculties.length === 0) throw new InSISParseError('Timetable index lists no faculties')

	LoggerJobContext.add({ faculties_count: faculties.length })

	const data: ScraperInSISFacultyTimetables = { faculties_count: faculties.length }

	await QueueService.queueFacultyTimetableRequests(faculties)

	await QueueService.addFacultyTimetablesResponse(data)

	return data
}
