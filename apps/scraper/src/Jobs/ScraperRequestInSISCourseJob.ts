import { createHash } from 'crypto'
import type { ScraperInSISCourse, ScraperInSISCourseRequestJob } from '@kreditozrouti/types'
import { extractYear } from '@kreditozrouti/core/utils'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISParseError, InSISRateLimitError } from '@scraper/Errors/InSISErrors'
import ExtractInSISCourseService, { COURSE_EXTRACTOR_VERSION } from '@scraper/Services/ExtractInSISCourseService'
import { InSISBreakerService } from '@scraper/Services/InSISBreakerService'
import { createInSISClient, requestError } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'
import { withCzechLang, withEnglishJazyk } from '@scraper/Utils/HTTPUtils'

/** Of what was extracted, not of the page: InSIS prints a random id and changing icon links into every one. */
function contentHash(content: object): string {
	return createHash('sha256')
		.update(`v${COURSE_EXTRACTOR_VERSION}:${JSON.stringify(content)}`)
		.digest('hex')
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

/** The course, or null when InSIS says there is no such course. */
function readCourse(html: string, url: string): ScraperInSISCourse | null {
	if (ExtractInSISCourseService.isNotFound(html)) return null

	const unknown = ExtractInSISCourseService.missingLabels(html)
	if (unknown.length > 0) throw new InSISParseError(`Course page without its usual labels: ${unknown.join(' ')}`)

	const course = ExtractInSISCourseService.extract(html, url)
	const missing = missingRequiredFields(course)
	if (missing.length > 0) throw new InSISParseError(`Course ${course.id} is missing required fields: ${missing.join(', ')}`)
	return course
}

/** Every version of a course page names its code, so a page without it is not this course. */
function readEnglishPage(html: string, ident: string): string {
	if (!html.includes(ident)) throw new InSISParseError(`English page of ${ident} does not name the course`)
	return html
}

/**
 * Scrapes a single InSIS course syllabus page.
 * Fetches both CS (jazyk=1) and EN (jazyk=3) versions.
 * Skips DB write only when both content hashes are unchanged.
 *
 * Throws InSISNetworkError when the page cannot be fetched and InSISParseError for a page without the required fields.
 * BullMQ retries both.
 *
 * @param origin whether a scrape queued the job, and whether it failed before. Bulk jobs wait while the course pages are
 * closed.
 */
export default async function ScraperRequestInSISCourseJob(
	data: ScraperInSISCourseRequestJob,
	{ isBulk, isRepeat }: { isBulk: boolean; isRepeat: boolean }
): Promise<ScraperInSISCourse | null> {
	const courseId = ExtractInSISCourseService.extractIdFromUrl(data.url)
	const client = createInSISClient('course')

	LoggerJobContext.add({ course_id: courseId, url: data.url })

	const heldMs = isBulk ? await InSISBreakerService.holdBulkCourse() : 0
	if (heldMs > 0) throw new InSISRateLimitError(Math.ceil(heldMs / 1000))

	const scrapedAt = new Date().toISOString()
	const csResult = await client.get(withCzechLang(data.url), html => readCourse(html, data.url))
	if (!csResult.success) {
		if (isBulk && csResult.retryAfter === undefined) await InSISBreakerService.bulkCourseUnusable(String(courseId ?? data.url), isRepeat)
		throw requestError(csResult, `Course ${courseId}`)
	}
	await InSISBreakerService.courseUsable()

	const course = csResult.data

	if (!course) {
		LoggerJobContext.add({ not_found: true, course_id: courseId })
		if (courseId !== null) await QueueService.addCourseNotFound(courseId, scrapedAt)
		return null
	}

	// Best-effort EN fetch: without it the API keeps the stored English texts
	const enResult = await client.get(withEnglishJazyk(withCzechLang(data.url)), html => readEnglishPage(html, course.ident ?? ''))
	if (!enResult.success && enResult.retryAfter !== undefined) throw requestError(enResult, `English page of course ${courseId}`)
	const english = enResult.success
		? {
				fields: ExtractInSISCourseService.extractEnglishFields(enResult.data),
				methods: ExtractInSISCourseService.extractEnglishAssessmentMethods(enResult.data)
			}
		: null

	// The same course can be asked for with other parameters in the URL.
	const csHash = contentHash({ ...course, url: null, url_id: null })
	const enHash = english && contentHash(english)

	// Skip if both hashes are unchanged
	if (data.content_hash_cs && data.content_hash_cs === csHash) {
		if (!enHash || (data.content_hash_en && data.content_hash_en === enHash)) {
			LoggerJobContext.add({ hash_hit: true, course_id: courseId })
			return null
		}
	}
	LoggerJobContext.add({ hash_miss: true, course_id: courseId })

	course.content_hash_cs = csHash
	course.content_hash_en = enHash

	if (english) {
		Object.assign(course, english.fields)

		if (course.assessment_methods && english.methods.length > 0) {
			course.assessment_methods = course.assessment_methods.map((m, i) => ({
				...m,
				method_en: english.methods[i] ?? null
			}))
		}
	}

	await QueueService.addCourseResponse(course, scrapedAt)

	return course
}
