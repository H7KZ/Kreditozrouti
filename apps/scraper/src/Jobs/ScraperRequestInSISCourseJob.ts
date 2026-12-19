import { createHash } from 'crypto'
import type { ScraperInSISCourse, ScraperInSISCourseRequestJob } from '@kreditozrouti/types'
import { extractYear } from '@kreditozrouti/core/utils'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISNetworkError, InSISParseError, InSISRateLimitError } from '@scraper/Errors/InSISErrors'
import ExtractInSISCourseService, { COURSE_EXTRACTOR_VERSION } from '@scraper/Services/ExtractInSISCourseService'
import { createInSISClient } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'
import { withCzechLang, withEnglishJazyk } from '@scraper/Utils/HTTPUtils'

function contentHash(html: string): string {
	return createHash('sha256').update(`v${COURSE_EXTRACTOR_VERSION}:${html}`).digest('hex')
}

/**
 * Names the fields every course has, so a page whose labels changed fails loudly instead of overwriting a good row
 * with nulls. A login or maintenance page answered with 200 lands here as well, hence the retry.
 */
export function missingRequiredFields(course: ScraperInSISCourse): string[] {
	const missing: string[] = []
	if (!course.ident) missing.push('ident')
	if (!course.faculty?.ident) missing.push('faculty')
	// Some courses run for a whole year, so a period without a semester is complete.
	if (!extractYear(course.period)) missing.push('period')
	if (course.timetable === null) missing.push('timetable')
	return missing
}

/**
 * Scrapes a single InSIS course syllabus page.
 * Fetches both CS (jazyk=1) and EN (jazyk=3) versions.
 * Skips DB write only when both content hashes are unchanged.
 *
 * Throws InSISNetworkError on HTTP failures (retryable, up to 3 attempts).
 * Throws InSISParseError on extraction failures and on pages without the required fields (retried the same way).
 */
export default async function ScraperRequestInSISCourseJob(data: ScraperInSISCourseRequestJob): Promise<ScraperInSISCourse | null> {
	const courseId = ExtractInSISCourseService.extractIdFromUrl(data.url)
	const client = createInSISClient('course')

	LoggerJobContext.add({ course_id: courseId, url: data.url })

	const csResult = await client.get<string>(withCzechLang(data.url))

	if (!csResult.success) {
		if (csResult.retryAfter !== undefined) throw new InSISRateLimitError(csResult.retryAfter)
		throw new InSISNetworkError(`HTTP request failed for course ${courseId} at ${data.url}`)
	}

	const csHash = contentHash(csResult.data)

	// Best-effort EN fetch: without it the API keeps the stored English texts
	let enHtml: string | null = null
	let enHash: string | null = null

	const enResult = await client.get<string>(withEnglishJazyk(withCzechLang(data.url)))
	if (!enResult.success && enResult.retryAfter !== undefined) throw new InSISRateLimitError(enResult.retryAfter)
	if (enResult.success) {
		enHtml = enResult.data
		enHash = contentHash(enHtml)
	}

	// Skip if both hashes are unchanged
	if (data.content_hash_cs && data.content_hash_cs === csHash) {
		if (!enHash || (data.content_hash_en && data.content_hash_en === enHash)) {
			LoggerJobContext.add({ hash_hit: true, course_id: courseId })
			return null
		}
	}
	LoggerJobContext.add({ hash_miss: true, course_id: courseId })

	if (ExtractInSISCourseService.isNotFound(csResult.data)) {
		LoggerJobContext.add({ not_found: true, course_id: courseId })
		if (courseId !== null) {
			await QueueService.addCourseNotFound(courseId)
		}
		return null
	}

	try {
		const course = ExtractInSISCourseService.extract(csResult.data, data.url)

		if (!course) {
			throw new InSISParseError(`Course extraction returned null for ${courseId}`)
		}

		const missing = missingRequiredFields(course)
		if (missing.length > 0) {
			throw new InSISParseError(`Course ${courseId} is missing required fields: ${missing.join(', ')}`)
		}

		course.content_hash_cs = csHash
		course.content_hash_en = enHash

		if (enHtml) {
			const enFields = ExtractInSISCourseService.extractEnglishFields(enHtml)
			Object.assign(course, enFields)

			const enMethodNames = ExtractInSISCourseService.extractEnglishAssessmentMethods(enHtml)
			if (course.assessment_methods && enMethodNames.length > 0) {
				course.assessment_methods = course.assessment_methods.map((m, i) => ({
					...m,
					method_en: enMethodNames[i] ?? null
				}))
			}
		}

		await QueueService.addCourseResponse(course)

		return course
	} catch (error) {
		if (error instanceof InSISParseError) throw error

		LoggerJobContext.add({
			error: 'Extraction error',
			message: (error as Error).message
		})
		throw new InSISParseError(`Extraction error for course ${courseId}: ${(error as Error).message}`)
	}
}
