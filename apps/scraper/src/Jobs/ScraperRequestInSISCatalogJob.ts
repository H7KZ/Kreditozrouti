import type { ScraperInSISCatalogRequestJob } from '@kreditozrouti/types'
import type { CatalogSearchOptions } from '@scraper/Services/ExtractInSISCatalogService'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISNetworkError, InSISParseError, InSISRateLimitError } from '@scraper/Errors/InSISErrors'
import { recordSilentFailure } from '@scraper/metrics'
import ExtractInSISCatalogService from '@scraper/Services/ExtractInSISCatalogService'
import ExtractInSISCourseService from '@scraper/Services/ExtractInSISCourseService'
import { createInSISClient } from '@scraper/Services/InSISHTTPClientService'
import { QueueService } from '@scraper/Services/QueueService'
import { runWithConcurrency } from '@scraper/Utils/ConcurrencyUtils'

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
	const found = await runWithConcurrency(combos, CATALOG_CONCURRENCY, ({ faculty, period }) =>
		scrapeCatalogPage(client, faculty.id, period.yearId, period.id, data.auto_queue_courses ?? false, allowedIdents)
	)

	const totalFound = found.reduce((sum, count) => sum + count, 0)
	LoggerJobContext.add({ courses_found: totalFound })

	// One faculty without courses is normal, a whole catalog without any is a changed page or a period InSIS does not offer.
	if (totalFound === 0) recordSilentFailure('catalog')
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
	const result = await client.get(Config.insis.catalogExtendedSearchUrl)

	if (!result.success) {
		if (result.retryAfter !== undefined) throw new InSISRateLimitError(result.retryAfter)
		throw new InSISNetworkError('Catalog search form could not be fetched')
	}

	const options = ExtractInSISCatalogService.extractSearchOptions(result.data)

	if (!options.faculties.length || !options.periods.length) {
		throw new InSISParseError('Catalog search form lists no faculties or no periods')
	}

	return options
}

async function scrapeCatalogPage(
	client: ReturnType<typeof createInSISClient>,
	facultyId: number,
	periodId: number,
	facultyPeriodId: number,
	autoQueueCourses: boolean,
	allowedIdents: Set<string> | null
): Promise<number> {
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

	const result = await client.post<string>(Config.insis.catalogUrl, params.toString())

	if (!result.success) {
		if (result.retryAfter !== undefined) throw new InSISRateLimitError(result.retryAfter)
		LoggerJobContext.add({
			error: 'Catalog page fetch failed'
		})
		recordSilentFailure('catalog')
		return 0
	}

	let courses = ExtractInSISCatalogService.extractCourses(result.data)
	const foundCount = courses.length

	if (allowedIdents !== null) {
		courses = courses.filter(c => allowedIdents.has(c.ident))
	}

	await QueueService.addCatalogResponse(courses.map(c => c.url))

	if (courses.length && autoQueueCourses) {
		const coursesWithIds = courses.map(c => ({
			url: c.url,
			courseId: ExtractInSISCourseService.extractIdFromUrl(c.url)
		}))

		await QueueService.queueCourseRequests(coursesWithIds)
	}

	return foundCount
}
