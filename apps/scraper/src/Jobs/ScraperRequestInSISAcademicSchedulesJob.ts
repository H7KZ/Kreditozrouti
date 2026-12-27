import type { ScraperInSISAcademicSchedules, ScraperInSISAcademicSchedulesRequestJob } from '@kreditozrouti/types'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISParseError } from '@scraper/Errors/InSISErrors'
import { recordSilentFailure } from '@scraper/metrics'
import ExtractInSISAcademicScheduleService, { CALENDAR_TITLE } from '@scraper/Services/ExtractInSISAcademicScheduleService'
import { createInSISClient, requestError } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'
import { runWithConcurrency } from '@scraper/Utils/ConcurrencyUtils'
import { hasTitle } from '@scraper/Utils/HTMLUtils'

// Throughput tuning only, not a safety limit. The ceiling on requests reaching InSIS is enforced
// globally in InSISRateLimitService; see docs/adr/0002-global-insis-rate-limit-not-a-concurrency-knob.md.
const FACULTY_CONCURRENCY = 4

function readFaculties(html: string) {
	const faculties = ExtractInSISAcademicScheduleService.extractFaculties(html)
	if (faculties.length === 0) throw new InSISParseError('Calendar index lists no faculties')
	return faculties
}

function readPeriods(html: string, facultyId: number) {
	const periods = ExtractInSISAcademicScheduleService.extractPeriods(html, facultyId)
	if (periods.length === 0 && !hasTitle(html, CALENDAR_TITLE)) throw new InSISParseError('Not a calendar page')
	return periods
}

export default async function ScraperRequestInSISAcademicSchedulesJob(_data: ScraperInSISAcademicSchedulesRequestJob): Promise<ScraperInSISAcademicSchedules> {
	const client = createInSISClient('harmonogram')

	const initialResult = await client.get(Config.insis.harmonogramUrl, readFaculties)
	if (!initialResult.success) throw requestError(initialResult, 'Calendar index')

	const faculties = initialResult.data

	LoggerJobContext.add({ faculties_count: faculties.length })

	let failedFacultiesCount = 0
	const allPeriods = (
		await runWithConcurrency(faculties, FACULTY_CONCURRENCY, async faculty => {
			const url = `${Config.insis.harmonogramUrl}?fakulta=${faculty.insis_faculty_id}`
			const periods = await client.getSilent(url, html => readPeriods(html, faculty.insis_faculty_id))
			if (!periods) {
				failedFacultiesCount++
				recordSilentFailure('academic_schedule')
				LoggerJobContext.add({
					warning: 'Failed to fetch faculty periods',
					insis_faculty_id: faculty.insis_faculty_id
				})
				return []
			}
			return periods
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
