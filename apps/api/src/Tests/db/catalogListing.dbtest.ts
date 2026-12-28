import type { ScraperInSISPeriodListing } from '@kreditozrouti/types'
import type { Job } from 'bullmq'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { scraper } from '@api/bullmq'
import { mysql, redis } from '@api/clients'
import ScraperResponseHandler from '@api/Handlers/ScraperResponseHandler'
import { metricsHandler } from '@api/metrics'
import ScrapePeriodService from '@api/Services/ScrapePeriodService'
import ScraperService from '@api/Services/ScraperService'
import { migrate } from './support'

const STORED = 100
const PERIOD = { semester: 'LS', year: 2026 } as const
const NEXT = { semester: 'ZS', year: 2027 } as const
const OLD = { semester: 'ZS', year: 2025 } as const

const urlOf = (id: number) => `https://insis.vse.cz/katalog/syllabus.pl?predmet=${id}`
/** Stored are 1-100 in the current period, 1001-1100 in the next and 2001-2100 in an old one. */
const PERIODS = [
	[PERIOD, 1],
	[NEXT, 1001],
	[OLD, 2001]
] as const
const idsFrom = (first: number) => Array.from({ length: STORED }, (_, index) => first + index)

const listing = (period: { semester: 'LS' | 'ZS'; year: number }, first: number, ...gone: number[]): ScraperInSISPeriodListing => ({
	...period,
	course_ids: [...idsFrom(first).filter(id => !gone.includes(id)), 9000 + first]
})
/** Handles one answer of the scraper as the worker of a replica does. */
const receive = (...complete_periods: ScraperInSISPeriodListing[]) =>
	ScraperResponseHandler({ name: 'test', data: { type: 'InSIS:Catalog', catalog: { urls: [], complete_periods } } } as unknown as Job)

const queuedJobs = () => scraper.queue.request.getJobs(['waiting', 'prioritized', 'delayed'])
const queuedUrls = async () => (await queuedJobs()).map(job => (job.data as { url: string }).url).sort()

async function listings(outcome: string): Promise<number> {
	const send = vi.fn<(text: string) => void>()
	await metricsHandler({ headers: {} } as never, { set: vi.fn(), send } as never)
	return Number(new RegExp(`catalog_listings_total\\{outcome="${outcome}"\\} (\\d+)`).exec(send.mock.calls[0][0])?.[1])
}

beforeAll(async () => {
	await migrate()
	await scraper.waitForQueues()
	await mysql
		.insertInto('insis_courses')
		.values(PERIODS.flatMap(([period, first]) => idsFrom(first).map(id => ({ id, url: urlOf(id), ident: `T${id}`, ...period }))))
		.execute()
	vi.spyOn(ScrapePeriodService, 'getExpectedPeriods').mockResolvedValue([PERIOD, NEXT])
})
afterAll(async () => {
	await scraper.closeWorkers()
	await Promise.all([scraper.queue.request.close(), scraper.queue.response.close()])
})
beforeEach(async () => {
	await redis.flushdb()
})

describe('a complete listing of the catalog', () => {
	it('sends the stored courses it does not name to be scraped, last and in bulk', async () => {
		await receive(listing(PERIOD, 1, 7, 9))
		const jobs = await queuedJobs()
		expect(jobs.map(({ data }) => data).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))).toEqual([
			{ type: 'InSIS:Course', url: urlOf(7) },
			{ type: 'InSIS:Course', url: urlOf(9) }
		])
		expect(jobs.every(({ opts }) => opts.priority! > 0)).toBe(true)
	})

	it('deletes nothing itself', async () => {
		await receive(listing(PERIOD, 1, 7), listing(NEXT, 1001))
		const { count } = await mysql
			.selectFrom('insis_courses')
			.select(eb => eb.fn.countAll().as('count'))
			.executeTakeFirstOrThrow()
		expect(Number(count)).toBe(3 * STORED)
	})

	it('queues every course once when two replicas handle it at the same time, and again when it comes once more', async () => {
		await Promise.all([receive(listing(PERIOD, 1, 7, 9)), receive(listing(PERIOD, 1, 7, 9))])
		await receive(listing(PERIOD, 1, 7, 9))
		expect(await queuedUrls()).toEqual([urlOf(7), urlOf(9)])
	})

	it.each([
		['together', (a: ScraperInSISPeriodListing, b: ScraperInSISPeriodListing) => receive(a, b)],
		['one after the other', async (a: ScraperInSISPeriodListing, b: ScraperInSISPeriodListing) => (await receive(a), receive(b))],
		['the other way round', async (a: ScraperInSISPeriodListing, b: ScraperInSISPeriodListing) => (await receive(b), receive(a))]
	])('is compared only with the courses of its own period, when two periods arrive %s', async (_name, arrive) => {
		await arrive(listing(PERIOD, 1, 7), listing(NEXT, 1001, 1003))
		expect(await queuedUrls()).toEqual([urlOf(1003), urlOf(7)].sort())
	})

	it('changes nothing for a period nobody plans any more', async () => {
		await receive(listing(OLD, 2001, 2005))
		expect(await queuedUrls()).toEqual([])
	})

	it('is refused, and counted as such, when it misses more than a few of the stored courses', async () => {
		const before = [await listings('compared'), await listings('refused')]
		await receive(listing(PERIOD, 1, ...idsFrom(1).slice(0, 10)))
		expect(await queuedUrls()).toHaveLength(10)
		await redis.flushdb()

		await receive(listing(PERIOD, 1, ...idsFrom(1).slice(0, 11)))
		await receive({ ...PERIOD, course_ids: [] })
		expect(await queuedUrls()).toEqual([])
		expect([await listings('compared'), await listings('refused')]).toEqual([before[0] + 1, before[1] + 2])
	})
})

describe('a catalog scrape', () => {
	const requested = async () => (await queuedJobs()).map(({ data }) => (data as { report_listing?: boolean }).report_listing)

	it('asks for the listing only when it covers all faculties', async () => {
		await mysql.insertInto('insis_faculties').values({ id: 'FIS' }).execute()
		const { insertId } = await mysql
			.insertInto('insis_study_plans')
			.values({ url: 'https://example.test/plan', ident: 'P', faculty_id: 'FIS', semester: 'ZS', year: 2026, mode_of_study: 'prezenční' })
			.executeTakeFirstOrThrow()
		await mysql
			.insertInto('insis_study_plans_course_idents')
			.values({ study_plan_id: Number(insertId), course_ident: 'T1', group: 'faculty_specific', category: 'compulsory' })
			.execute()

		await ScraperService.enqueueCatalogScrape({ periods: [PERIOD], auto_queue_courses: true }, 'Scheduled')
		expect(await requested()).toEqual([true])
		await ScraperService.enqueueCatalogScrape({ periods: [PERIOD], auto_queue_courses: true, faculties: ['x'] }, 'Manual')
		expect((await requested()).sort()).toEqual([false, true])
	})

	it('looking for missing courses asks for none', async () => {
		await ScraperService.sweepMissingCourses()
		const asked = await requested()
		expect(asked.length).toBeGreaterThan(0)
		expect(asked.some(Boolean)).toBe(false)
	})
})
