import type { InSISSemester, ScraperInSISCatalogRequestJob, ScraperInSISPeriodListing } from '@kreditozrouti/types'
import type { CatalogCourse, CatalogSearchOptions } from '@scraper/Services/ExtractInSISCatalogService'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISParseError } from '@scraper/Errors/InSISErrors'
import { recordSilentFailure } from '@scraper/metrics'
import ExtractInSISCatalogService from '@scraper/Services/ExtractInSISCatalogService'
import ExtractInSISCourseService from '@scraper/Services/ExtractInSISCourseService'
import { CATALOG_TITLE, createInSISClient, requestError } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'
import { runWithConcurrency } from '@scraper/Utils/ConcurrencyUtils'
import { hasTitle } from '@scraper/Utils/HTMLUtils'

// Throughput tuning only, not a safety limit. The ceiling on requests reaching InSIS is enforced
// globally in InSISRateLimitService; see docs/adr/0002-global-insis-rate-limit-not-a-concurrency-knob.md.
const CATALOG_CONCURRENCY = 4

/**
 * Scrapes the InSIS course catalog.
 *
 * Phase 1: Discovers available faculties and academic periods
 * Phase 2: Searches each faculty in its own periods, extracting course URLs
 *
 * Discovery failures are thrown, so BullMQ retries the whole job. A single failed search is only counted: the other
 * faculties still go through and the next run repeats it.
 */
export default async function ScraperRequestInSISCatalogJob(data: ScraperInSISCatalogRequestJob): Promise<void> {
	const client = createInSISClient('catalog')

	// Phase 1: Discovery
	const options = await discoverSearchOptions(client)

	let faculties = options.faculties
	if (data.faculties && data.faculties.length > 0) {
		faculties = faculties.filter(faculty => data.faculties!.map(f => f.toLowerCase()).includes(faculty.name.toLowerCase()))
	}

	let periods = options.periods
	if (data.periods && data.periods.length > 0) {
		periods = periods.filter(op => data.periods!.some(dp => dp.semester === op.semester && dp.year === op.year))
	}

	const combos = pairFacultiesWithPeriods(faculties, periods)

	LoggerJobContext.add({
		faculties_count: faculties.length,
		periods_count: periods.length,
		searches_count: combos.length,
		concurrency: CATALOG_CONCURRENCY
	})

	const allowedIdents = data.allowed_idents && data.allowed_idents.length > 0 ? new Set(data.allowed_idents) : null

	// Phase 2: Scrape
	const searches = await runWithConcurrency(combos, CATALOG_CONCURRENCY, async ({ faculty, period }) => ({
		period,
		courses: await scrapeCatalogPage(client, faculty.id, period.yearId, period.id, data.auto_queue_courses ?? false, allowedIdents)
	}))

	const totalFound = searches.reduce((sum, { courses }) => sum + (courses?.length ?? 0), 0)
	LoggerJobContext.add({ courses_found: totalFound })

	// One faculty without courses is normal, a whole catalog without any is a changed page or a period InSIS does not offer.
	if (totalFound === 0) recordSilentFailure('catalog')

	if (data.report_listing && !data.faculties?.length) {
		const complete = completePeriods(data.periods ?? [], searches)
		LoggerJobContext.add({ complete_periods: complete.map(({ semester, year }) => `${semester} ${year}`) })
		if (complete.length > 0) await QueueService.addCatalogListing(complete)
	}
}

/** The periods of which every search succeeded, each with the courses of all its faculties. */
function completePeriods(
	requested: { semester: InSISSemester | null; year: number }[],
	searches: { period: CatalogSearchOptions['periods'][number]; courses: CatalogCourse[] | null }[]
): ScraperInSISPeriodListing[] {
	return requested.flatMap(({ semester, year }) => {
		const own = searches.filter(({ period }) => period.semester === semester && period.year === year)
		if (own.length === 0 || own.some(({ courses }) => courses === null)) return []
		const ids = own.flatMap(({ courses }) => courses!.map(({ url }) => ExtractInSISCourseService.extractIdFromUrl(url)))
		return ids.includes(null) ? [] : [{ semester, year, course_ids: [...new Set(ids as number[])] }]
	})
}

/**
 * A period belongs to one faculty: its identifier starts with the faculty's, e.g. `I30_1223`. Searching it under another
 * faculty finds nothing and only costs InSIS a request.
 */
export function pairFacultiesWithPeriods(
	faculties: CatalogSearchOptions['faculties'],
	periods: CatalogSearchOptions['periods']
): { faculty: CatalogSearchOptions['faculties'][number]; period: CatalogSearchOptions['periods'][number] }[] {
	return periods.flatMap(period =>
		faculties.filter(f => f.identifier && f.identifier === period.identifier?.split('_')[0]).map(faculty => ({ faculty, period }))
	)
}

async function discoverSearchOptions(client: ReturnType<typeof createInSISClient>): Promise<CatalogSearchOptions> {
	const result = await client.get(Config.insis.catalogExtendedSearchUrl, readSearchOptions)
	if (!result.success) throw requestError(result, 'Catalog search form')
	return result.data
}

function readSearchOptions(html: string): CatalogSearchOptions {
	const options = ExtractInSISCatalogService.extractSearchOptions(html)
	if (!options.faculties.length || !options.periods.length) throw new InSISParseError('Catalog search form lists no faculties or no periods')
	return options
}

/** A faculty without courses in a period is normal, and its page still has the title of the catalog. */
function readCourses(html: string): CatalogCourse[] {
	const courses = ExtractInSISCatalogService.extractCourses(html)
	if (courses.length === 0 && !hasTitle(html, CATALOG_TITLE)) throw new InSISParseError('Not a catalog page')
	return courses
}

/** Queues what one search lists. Returns all of it, also courses that are not allowed, or null when the search failed. */
async function scrapeCatalogPage(
	client: ReturnType<typeof createInSISClient>,
	facultyId: number,
	periodId: number,
	facultyPeriodId: number,
	autoQueueCourses: boolean,
	allowedIdents: Set<string> | null
): Promise<CatalogCourse[] | null> {
	const params = new URLSearchParams({
		kredity_od: '',
		kredity_do: '',
		fakulta: facultyId.toString(),
		obdobi: periodId.toString(),
		obdobi_fak: facultyPeriodId.toString(),
		vyhledat_rozsirene: 'Vyhledat předměty',
		jak: 'rozsirene',
		lang: 'cz'
	})

	const result = await client.post(Config.insis.catalogUrl, params.toString(), readCourses)

	if (!result.success) {
		if (result.retryAfter !== undefined) throw requestError(result, 'Catalog page')
		LoggerJobContext.add({
			error: 'Catalog page fetch failed'
		})
		recordSilentFailure('catalog')
		return null
	}

	const courses = allowedIdents === null ? result.data : result.data.filter(c => allowedIdents.has(c.ident))

	await QueueService.addCatalogResponse(courses.map(c => c.url))

	if (courses.length && autoQueueCourses) {
		const coursesWithIds = courses.map(c => ({
			url: c.url,
			courseId: ExtractInSISCourseService.extractIdFromUrl(c.url)
		}))

		await QueueService.queueCourseRequests(coursesWithIds)
	}

	return result.data
}
