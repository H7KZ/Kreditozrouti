import type { ScraperInSISAcademicSchedules, ScraperInSISAcademicSchedulesRequestJob } from '@kreditozrouti/types'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISNetworkError, InSISParseError, InSISRateLimitError } from '@scraper/Errors/InSISErrors'
import { recordSilentFailure } from '@scraper/metrics'
import ExtractInSISAcademicScheduleService from '@scraper/Services/ExtractInSISAcademicScheduleService'
import { createInSISClient } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'
import { runWithConcurrency } from '@scraper/Utils/ConcurrencyUtils'

// Throughput tuning only, not a safety limit. The ceiling on requests reaching InSIS is enforced
// globally in InSISRateLimitService; see docs/adr/0002-global-insis-rate-limit-not-a-concurrency-knob.md.
const FACULTY_CONCURRENCY = 4

export default async function ScraperRequestInSISAcademicSchedulesJob(_data: ScraperInSISAcademicSchedulesRequestJob): Promise<ScraperInSISAcademicSchedules> {
	const client = createInSISClient('harmonogram')

	const initialResult = await client.get<string>(Config.insis.harmonogramUrl)

	if (!initialResult.success) {
		if (initialResult.retryAfter !== undefined) throw new InSISRateLimitError(initialResult.retryAfter)
		throw new InSISNetworkError(`Calendar index could not be fetched (HTTP ${initialResult.status ?? 'none'})`)
	}

	const faculties = ExtractInSISAcademicScheduleService.extractFaculties(initialResult.data)

	if (faculties.length === 0) throw new InSISParseError('Calendar index lists no faculties')

	LoggerJobContext.add({ faculties_count: faculties.length })

	let failedFacultiesCount = 0
	const allPeriods = (
		await runWithConcurrency(faculties, FACULTY_CONCURRENCY, async faculty => {
			const url = `${Config.insis.harmonogramUrl}?fakulta=${faculty.insis_faculty_id}`
			const result = await client.get<string>(url)
			if (!result.success) {
				if (result.retryAfter !== undefined) throw new InSISRateLimitError(result.retryAfter)
				failedFacultiesCount++
				recordSilentFailure('academic_schedule')
				LoggerJobContext.add({
					warning: 'Failed to fetch faculty periods',
					insis_faculty_id: faculty.insis_faculty_id
				})
				return []
			}
			return ExtractInSISAcademicScheduleService.extractPeriods(result.data, faculty.insis_faculty_id)
		})
	).flat()

	LoggerJobContext.add({
		periods_count: allPeriods.length,
		...(failedFacultiesCount > 0 && {
			failed_faculties_count: failedFacultiesCount,
			periods_may_be_incomplete: true
		})
	})

	const schedules: ScraperInSISAcademicSchedules = {
		faculties_count: faculties.length,
		periods_count: allPeriods.length
	}

	if (allPeriods.length > 0) {
		await QueueService.queueAcademicScheduleRequests(
			allPeriods.map(period => ({
				insis_faculty_id: period.insis_faculty_id,
				insis_period_id: period.insis_period_id,
				faculty_ident: period.faculty_ident,
				semester: period.semester,
				year: period.year,
				level: period.level,
				starts_at: period.starts_at,
				ends_at: period.ends_at
			}))
		)
	}

	await QueueService.addAcademicSchedulesResponse(schedules)

	return schedules
}
