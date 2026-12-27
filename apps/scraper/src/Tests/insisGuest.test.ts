import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { ScraperInSISCatalogResponseJob, ScraperInSISCourse, ScraperRequestJob } from '@kreditozrouti/types'
import type { Job } from 'bullmq'
import type { AddressInfo } from 'node:net'
import { BulkScrapePriority } from '@kreditozrouti/core/queue'
import { DelayedError } from 'bullmq'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeRedis } from './fakeRedis'
import { answers, startInSISStub } from './insisStub'

/**
 * What InSIS receives from us, counted at a local server that plays it: the real job handler, jobs, client and limiter,
 * with Redis in memory and a queue that follows the attempts and delays of BullMQ on a virtual clock.
 */
const redis = vi.hoisted(() => ({ current: null as unknown as FakeRedis }))
const insis = vi.hoisted(() => ({
	baseDomain: '',
	catalogUrl: '',
	catalogExtendedSearchUrl: '',
	studyPlansUrl: '',
	harmonogramUrl: '',
	rozvrhyViewUrl: '',
	defaultReferrer: 'https://insis.vse.cz',
	requestTimeoutMs: 30_000,
	rateLimit: { requestsPerSecond: 4, burst: 8, maxWaitMs: 30_000 }
}))
const queued = vi.hoisted(() => ({ request: [] as unknown[], response: [] as unknown[] }))
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }))

vi.mock('@scraper/clients', async () => {
	const { FakeRedis } = await import('./fakeRedis')
	redis.current = new FakeRedis()
	return { redis: redis.current }
})
vi.mock('@scraper/Config/Config', () => ({ default: { insis, build: {} } }))
vi.mock('@scraper/logger', () => ({ logger: log }))
vi.mock('@scraper/Context/LoggerJobContext', () => ({
	default: { add: vi.fn(), get: () => ({}), log, run: (task: () => Promise<void>) => task() }
}))
vi.mock('@scraper/bullmq', () => {
	const queue = (jobs: unknown[]) => ({
		add: (_name: string, data: unknown) => Promise.resolve(void jobs.push(data)),
		addBulk: (added: { data: unknown }[]) => Promise.resolve(void jobs.push(...added.map(job => job.data)))
	})
	return { default: { queue: { request: queue(queued.request), response: queue(queued.response) } } }
})

const { default: ScraperRequestHandler } = await import('../Handlers/ScraperRequestHandler')
const { startMetricsServer } = await import('../metrics')

// Parses hundreds of real pages.
vi.setConfig({ testTimeout: 30_000 })

const HOUR = 3_600_000
const JOB_ATTEMPTS = 3
const REPLICAS = 2

let stub: Awaited<ReturnType<typeof startInSISStub>>

beforeAll(async () => {
	stub = await startInSISStub()
	insis.baseDomain = stub.baseDomain
	insis.catalogUrl = `${stub.baseDomain}/katalog/`
	insis.catalogExtendedSearchUrl = `${insis.catalogUrl}index.pl?jak=rozsirene`
	insis.studyPlansUrl = `${insis.catalogUrl}plany.pl?lang=cz`
	insis.rozvrhyViewUrl = `${insis.catalogUrl}rozvrhy_view.pl`
	insis.harmonogramUrl = `${stub.baseDomain}/student/harmonogram.pl`
})
afterAll(() => stub.close())

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] })
	redis.current.clear()
	stub.requests.length = 0
	stub.answer = answers.ok
	queued.request.length = 0
	queued.response.length = 0
	insis.requestTimeoutMs = 30_000
})
afterEach(() => vi.useRealTimers())

const course = (id: number): ScraperRequestJob => ({ type: 'InSIS:Course', url: `${insis.catalogUrl}syllabus.pl?predmet=${id}` })
const courses = (count: number) => Array.from({ length: count }, (_, i) => course(100_000 + i))

/** The right pages, each changed a little. */
const changed =
	(change: (page: string) => string): typeof answers.ok =>
	(req, res) => {
		const end = res.end.bind(res)
		res.end = ((body: string) => end(change(body))) as typeof res.end
		answers.ok(req, res)
	}

/** What a scrape queues; without it a job is one somebody waits for. */
const inBulk = { priority: BulkScrapePriority }

/** Works the jobs off like two replicas would, jumping over the waits, and stops when the given time is over. */
async function work(jobs: ScraperRequestJob[], hours = 1, opts: { priority?: number } = inBulk) {
	const end = Date.now() + hours * HOUR
	const result = { done: 0, failed: 0, left: 0 }
	const waiting = jobs.map(data => ({ data, at: Date.now(), attemptsMade: 0 }))

	const run = async (job: (typeof waiting)[number]) => {
		const moveToDelayed = (at: number) => Promise.resolve(void (job.at = at))
		const updateData = (data: ScraperRequestJob) => Promise.resolve(void (job.data = data))
		try {
			await ScraperRequestHandler({ ...job, name: 'test', opts, moveToDelayed, updateData } as unknown as Job<ScraperRequestJob>)
			result.done++
		} catch (error) {
			if (!(error instanceof DelayedError)) {
				job.attemptsMade++
				if (job.attemptsMade === JOB_ATTEMPTS) {
					result.failed++
					return
				}
				job.at = Date.now() + 10_000 * 2 ** (job.attemptsMade - 1)
			}
			waiting.push(job)
		}
	}

	while (waiting.length > 0) {
		waiting.sort((a, b) => a.at - b.at)
		if (waiting[0].at > end) break
		if (waiting[0].at > Date.now()) vi.setSystemTime(waiting[0].at)
		const due = waiting.filter(job => job.at <= Date.now()).slice(0, REPLICAS)
		waiting.splice(0, due.length)
		await Promise.all(due.map(run))
	}
	result.left = waiting.length
	return result
}

describe('requests that reach InSIS', () => {
	it('are two per course when all is well, each for one token', async () => {
		expect(await work(courses(5))).toEqual({ done: 5, failed: 0, left: 0 })
		expect(stub.requests).toHaveLength(10)
		expect(redis.current.tokens).toBe(10)
	})

	it('never outnumber the tokens, whatever InSIS answers', async () => {
		for (const answer of [answers.redirectToItself, answers.status(500), answers.status(404), answers.login]) {
			redis.current.clear()
			stub.requests.length = 0
			stub.answer = answer
			await work([course(1)])
			expect(stub.requests.length).toBeGreaterThan(0)
			expect(redis.current.tokens).toBeGreaterThanOrEqual(stub.requests.length)
		}
	})

	it.each([
		['redirects', answers.redirectToItself, 3],
		['fails', answers.status(500), 6],
		['does not know it', answers.status(404), 3],
		['shows a login page instead', answers.login, 3]
	])('are few for one course when InSIS %s', async (_name, answer, most) => {
		stub.answer = answer
		expect(await work([course(1)])).toEqual({ done: 0, failed: 1, left: 0 })
		expect(stub.requests.length).toBeLessThanOrEqual(most)
	})

	it.each([
		['refuses us', answers.status(403)],
		['shows a login page', answers.login],
		['redirects', answers.redirectToItself],
		['is limiting us', answers.status(429)],
		['is broken', answers.status(500)]
	])('fade out during a full scrape when InSIS %s', async (_name, answer) => {
		stub.answer = answer
		await work(courses(60), 24)
		expect(stub.requests.length).toBeLessThanOrEqual(24)
	})

	it('start again by themselves after InSIS came back, beginning with one request for the catalog', async () => {
		stub.answer = answers.status(403)
		await work(courses(10), 0.01)
		const refused = stub.requests.length
		expect(refused).toBeLessThanOrEqual(2)

		let release: (() => void) | undefined
		stub.answer = (req, res) => {
			// Holds the first page back, so whoever else asks meanwhile shows.
			if (release) answers.ok(req, res)
			else release = () => answers.ok(req, res)
		}
		vi.setSystemTime(Date.now() + HOUR)
		const both = work(courses(4))
		await vi.waitFor(() => expect(release).toBeDefined())
		await new Promise(resolve => setTimeout(resolve, 100))
		expect(stub.requests.slice(refused)).toEqual(['GET /katalog/index.pl?jak=rozsirene'])
		release?.()
		expect(await both).toEqual({ done: 4, failed: 0, left: 0 })
		expect(redis.current.tokens).toBeGreaterThanOrEqual(stub.requests.length)
	})

	it.each([
		['shows a login page', answers.login],
		['fails', answers.status(500)],
		['redirects', answers.redirectToItself]
	])('go on when InSIS %s for many courses, but the catalog works', async (_name, broken) => {
		stub.answer = (req, res) => (req.url?.includes('predmet=666') ? broken : answers.ok)(req, res)
		const start = Date.now()
		expect(await work(Array.from({ length: 8 }, (_, i) => course(66_600 + i)))).toEqual({ done: 0, failed: 8, left: 0 })
		expect(Date.now() - start).toBeLessThan(60_000)

		const confirming = stub.requests.filter(request => request.includes('index.pl'))
		expect(confirming).toEqual(['GET /katalog/index.pl?jak=rozsirene'])
	})

	it('pause once the catalog is broken too, which two replicas find out with one request', async () => {
		stub.answer = (req, res) => {
			// Holds the first pages back, so both replicas have theirs at the same moment.
			setTimeout(() => answers.login(req, res), 20)
		}
		await work(courses(6), 0.01)
		expect(stub.requests.filter(request => request.includes('index.pl'))).toHaveLength(1)
		expect(await redis.current.pttl('scraper:insis:paused')).toBeGreaterThan(0)
	})

	it('are held up a minute, not longer, by a course InSIS refuses', async () => {
		stub.answer = (req, res) => (req.url?.includes('predmet=666') ? answers.status(403) : answers.ok)(req, res)
		const start = Date.now()
		expect(await work([course(666), ...courses(4)])).toEqual({ done: 4, failed: 1, left: 0 })
		expect(Date.now() - start).toBeLessThan(2 * 60_000)
	})

	it('are not held up longer when the first job after a pause wants a broken page', async () => {
		stub.answer = answers.status(403)
		await work([course(1)], 0.01)
		vi.setSystemTime(Date.now() + HOUR)

		stub.answer = (req, res) => (req.url?.includes('predmet=666') ? answers.login : answers.ok)(req, res)
		const start = Date.now()
		expect(await work([course(666), course(2)])).toEqual({ done: 1, failed: 1, left: 0 })
		expect(Date.now() - start).toBeLessThan(60_000)
	})

	it.each([
		['refuses them', answers.status(403)],
		['shows a login page', answers.login],
		['redirects', answers.redirectToItself]
	])('end soon when InSIS %s for every course, but the catalog works', async (_name, closed) => {
		stub.answer = (req, res) => (req.url?.includes('syllabus.pl') ? closed : answers.ok)(req, res)
		await work(courses(600), 24)
		expect(stub.requests.length).toBeLessThanOrEqual(70)
	})

	it('do not take a course that was told to wait for a broken one', async () => {
		stub.answer = answers.status(429, { 'Retry-After': '1' })
		for (let i = 0; i < 60; i++) {
			await redis.current.del('scraper:insis:paused', 'scraper:insis:testing', 'scraper:insis:pause_level')
			await work([course(100_000 + i)], 0)
		}
		stub.answer = answers.ok
		await redis.current.del('scraper:insis:paused', 'scraper:insis:testing', 'scraper:insis:pause_level')
		expect(stub.requests).toHaveLength(60)
		expect(await work(courses(4), 0.01)).toMatchObject({ done: 4 })
	})

	it('go on by themselves when InSIS opens the course pages again', async () => {
		stub.answer = (req, res) => (req.url?.includes('syllabus.pl') ? answers.login : answers.ok)(req, res)
		await work(courses(60), 0.01)
		stub.answer = answers.ok
		expect(await work(courses(20), 2)).toEqual({ done: 20, failed: 0, left: 0 })
	})

	it('do not stop for course pages that are broken here and there', async () => {
		stub.answer = (req, res) => {
			const id = /predmet=(\d+)/.exec(req.url ?? '')?.[1]
			const answer = !id ? answers.ok : Number(id) % 5 === 0 ? answers.login : answers.noCourse
			answer(req, res)
		}
		const start = Date.now()
		expect(await work(courses(600))).toEqual({ done: 480, failed: 120, left: 0 })
		expect(Date.now() - start).toBeLessThan(60_000)
	})

	it('do not stop for closed courses that visitors refresh, however many', async () => {
		stub.answer = (req, res) => (req.url?.includes('predmet=666') ? answers.login : answers.ok)(req, res)
		const closed = Array.from({ length: 100 }, (_, i) => course(666_000 + i))
		expect(await work(closed, 1, {})).toMatchObject({ done: 0, left: 0 })

		const start = Date.now()
		expect(await work(courses(4))).toEqual({ done: 4, failed: 0, left: 0 })
		expect(Date.now() - start).toBeLessThan(60_000)
	})

	it('stay away as long as InSIS asks, also for a day', async () => {
		stub.answer = answers.status(429, { 'Retry-After': '86400' })
		await work(courses(20), 23)
		expect(stub.requests.length).toBeLessThanOrEqual(2)
	})

	it('become rare when InSIS names a short break again and again', async () => {
		stub.answer = answers.status(429, { 'Retry-After': '5' })
		await work(courses(20), 24)
		expect(stub.requests.length).toBeLessThanOrEqual(12)
	})

	it('do not come from a job whose request had to wait while a pause began', async () => {
		redis.current.takeToken = () => {
			void redis.current.set('scraper:insis:paused', '1', 'PX', 60_000)
			return 20
		}
		try {
			await work([course(1)], 0.01)
		} finally {
			Reflect.deleteProperty(redis.current, 'takeToken')
		}
		expect(stub.requests).toHaveLength(0)
	})

	it('end after the time limit even when InSIS keeps sending', async () => {
		insis.requestTimeoutMs = 300
		stub.answer = answers.drip
		expect(await work([course(1)])).toEqual({ done: 0, failed: 1, left: 0 })
		expect(stub.requests).toHaveLength(3)
	})

	it('are none while the limiter cannot be asked, and the jobs keep their attempts', async () => {
		redis.current.broken = true
		expect(await work(courses(3), 1)).toEqual({ done: 0, failed: 0, left: 3 })
		expect(stub.requests).toHaveLength(0)

		redis.current.broken = false
		expect(await work(courses(3))).toEqual({ done: 3, failed: 0, left: 0 })
	})
})

describe('a walk through the study plans', () => {
	const walk: ScraperRequestJob = { type: 'InSIS:StudyPlans', periods: [{ semester: 'ZS', year: 2025 }] }
	const found = () => (queued.response as { plans: { urls: string[] } }[]).map(job => [...job.plans.urls].sort())

	/** What an undisturbed walk asks for and finds. */
	async function undisturbed() {
		await work([walk])
		const result = { requests: [...stub.requests].sort(), found: found() }
		stub.requests.length = 0
		queued.response.length = 0
		return result
	}

	it('opens only the periods it was asked for', async () => {
		const one = (await undisturbed()).requests
		await work([{ type: 'InSIS:StudyPlans' }])
		expect(one.length).toBeLessThan(stub.requests.length / 2)
		expect(one.filter(request => request.includes('poc_obdobi=')).length).toBeGreaterThan(0)
	})

	it('counts the pages it had to leave out', async () => {
		const server = startMetricsServer(0)
		await new Promise(resolve => server.once('listening', resolve))
		const leftOut = async () => {
			const text = await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/metrics`)).text()
			return Number(/^scraper_silent_failures_total\{job_type="study_plans"\} (\d+)/m.exec(text)?.[1] ?? 0)
		}
		const before = await leftOut()
		let broken: string | undefined
		stub.answer = (req, res) => {
			if (req.url?.includes('fakulta=')) broken ??= req.url
			return (req.url === broken ? answers.login : answers.ok)(req, res)
		}
		expect(await work([walk])).toMatchObject({ done: 1 })
		expect(found()[0].length).toBeGreaterThan(0)
		expect(await leftOut()).toBeGreaterThan(before)
		server.close()
	})

	it('goes on where it stopped when InSIS asks for a break again and again', async () => {
		const expected = await undisturbed()
		const read: string[] = []
		let count = 0
		stub.answer = (req, res) => {
			if (++count % 4 === 0) return answers.status(429, { 'Retry-After': '60' })(req, res)
			if (!req.url?.includes('index.pl')) read.push(`${req.method} ${req.url}`)
			answers.ok(req, res)
		}
		expect(await work([walk], 24)).toEqual({ done: 1, failed: 0, left: 0 })
		expect(read.sort()).toEqual(expected.requests)
		expect(new Set(read).size).toBe(read.length)
		expect(found()).toEqual(expected.found)
	})

	it('asks again for the pages that failed before the break', async () => {
		const expected = await undisturbed()
		const read: string[] = []
		let count = 0
		stub.answer = (req, res) => {
			count++
			if (count === 2 || count === 3) return answers.login(req, res)
			if (count === 4) return answers.status(429, { 'Retry-After': '60' })(req, res)
			if (!req.url?.includes('index.pl')) read.push(`${req.method} ${req.url}`)
			answers.ok(req, res)
		}
		expect(await work([walk], 24)).toEqual({ done: 1, failed: 0, left: 0 })
		expect(read.sort()).toEqual(expected.requests)
	})
})

describe('the listing of a period', () => {
	const period = { semester: 'ZS', year: 2026 } as const
	const catalog = (values: object = {}) => ({ type: 'InSIS:Catalog', periods: [period], report_listing: true, ...values }) as ScraperRequestJob
	const listings = () => (queued.response as ScraperInSISCatalogResponseJob[]).flatMap(job => job.catalog.complete_periods ?? [])

	/** Every search finds one course of its own, and later searches answer sooner. `answer` replaces the page of one search. */
	const eachSearch = (answer?: (search: number) => typeof answers.ok | undefined): typeof answers.ok => {
		let searches = 0
		return (req, res) => {
			if (req.method !== 'POST') return answers.ok(req, res)
			const search = searches++
			const page = `<title>Katalog předmětů</title><a href="syllabus.pl?predmet=${search + 1};lang=cz">4IT${100 + search} A</a>`
			setTimeout(() => (answer?.(search) ?? answers.page(page))(req, res), 40 - (search % 4) * 10)
		}
	}
	const searches = () => stub.requests.filter(request => request.startsWith('POST')).length

	it('names the courses of all faculties once, whatever search ends first', async () => {
		stub.answer = eachSearch()
		expect(await work([catalog({ allowed_idents: ['4IT100'] })])).toMatchObject({ done: 1 })
		expect(searches()).toBeGreaterThan(20)
		expect(listings()).toEqual([{ ...period, course_ids: expect.any(Array) as number[] }])
		expect([...listings()[0].course_ids].sort((a, b) => a - b)).toEqual(Array.from({ length: searches() }, (_, index) => index + 1))
	})

	it('is kept apart for each period', async () => {
		stub.answer = eachSearch()
		await work([catalog({ periods: [period, { semester: 'LS', year: 2026 }] })])
		expect(listings().map(({ semester, year }) => `${semester} ${year}`)).toEqual(['ZS 2026', 'LS 2026'])
		expect(listings().flatMap(({ course_ids }) => course_ids)).toHaveLength(searches())
	})

	it('is not reported when one search failed', async () => {
		const broken = answers.login
		stub.answer = eachSearch(search => (search >= 8 && search < 10 ? broken : undefined))
		expect(await work([catalog()])).toMatchObject({ done: 1 })
		expect(listings()).toEqual([])
	})

	it.each([
		['only some faculties were searched', { faculties: ['Fakulta informatiky a statistiky'] }],
		['nobody asked for it', { report_listing: undefined }],
		['InSIS does not offer the period', { periods: [{ semester: 'ZS', year: 2040 }] }]
	])('is not reported when %s', async (_name, values) => {
		stub.answer = eachSearch()
		expect(await work([catalog(values)])).toMatchObject({ done: 1 })
		expect(listings()).toEqual([])
	})
})

describe('the hash of a course', () => {
	const hashes = async (change: (page: string) => string) => {
		queued.response.length = 0
		stub.answer = changed(change)
		await work([course(1)])
		const { content_hash_cs, content_hash_en } = (queued.response as { course: ScraperInSISCourse }[])[0].course
		return [content_hash_cs, content_hash_en]
	}

	it('stays the same while only the page around the course changes', async () => {
		const stored = await hashes(page => page)
		expect(stored).toEqual([expect.stringMatching(/^[\da-f]{64}$/), expect.stringMatching(/^[\da-f]{64}$/)])
		const later = await hashes(page =>
			page.replace("'transaction_id':'2481268882'", "'transaction_id':'1'").replaceAll('icons.svg?1793367998', 'icons.svg?1793367999')
		)
		expect(later).toEqual(stored)
	})

	it('changes with the timetable', async () => {
		const [stored] = await hashes(page => page)
		const [moved] = await hashes(page => page.replace(/\d\d:\d\d-\d\d:\d\d<br/, '07:30-09:00<br'))
		expect(moved).not.toBe(stored)
	})

	it('changes with the English text, which has a hash of its own', async () => {
		const saved = (file: string) => readFileSync(path.join(import.meta.dirname, '../../../../fixtures/courses', file), 'utf8')
		// The saved pages are of two courses, and an English page has to name the course of the Czech one.
		const czech = saved('course-4SA260.html')
		const english = saved('course-4SA260-en.html').replaceAll('4SA260', '4SA620')
		const withEnglish = async (page: string) => {
			queued.response.length = 0
			stub.answer = (req, res) => answers.page(req.url?.includes('jazyk=3') ? page : czech)(req, res)
			await work([course(1)])
			return (queued.response as { course: ScraperInSISCourse }[])[0].course
		}
		const stored = await withEnglish(english)
		const later = await withEnglish(english.replaceAll('students', 'participants'))
		expect(later.content_hash_en).not.toBe(stored.content_hash_en)
		expect(later.content_hash_cs).toBe(stored.content_hash_cs)
	})

	it('is the same for another address of the same course', async () => {
		const [stored] = await hashes(page => page)
		queued.response.length = 0
		await work([{ type: 'InSIS:Course', url: `${insis.catalogUrl}syllabus.pl?predmet=1;zpet=/katalog/` }])
		expect((queued.response as { course: ScraperInSISCourse }[])[0].course.content_hash_cs).toBe(stored)
	})

	it('changes with the version of the extractor, which is how stored courses are repaired', async () => {
		const [stored] = await hashes(page => page)
		const shared = redis.current
		vi.resetModules()
		vi.doMock('@scraper/Services/ExtractInSISCourseService', async original => ({
			...(await original<typeof import('../Services/ExtractInSISCourseService')>()),
			COURSE_EXTRACTOR_VERSION: 999
		}))
		const { default: newerJob } = await import('../Jobs/ScraperRequestInSISCourseJob')
		const repaired = await newerJob(course(1) as Parameters<typeof newerJob>[0], { isBulk: false, isRepeat: false })
		vi.doUnmock('@scraper/Services/ExtractInSISCourseService')
		redis.current = shared
		expect(repaired!.content_hash_cs).not.toBe(stored)
	})
})

describe('a page that is not the one we asked for', () => {
	it.each<[string, () => ScraperRequestJob]>([
		['catalog', () => ({ type: 'InSIS:Catalog', faculties: ['fakulta informatiky a statistiky'], periods: [{ semester: 'LS', year: 2026 }] })],
		['study plans', () => ({ type: 'InSIS:StudyPlans', periods: [{ semester: 'ZS', year: 2025 }] })],
		['study plan', () => ({ type: 'InSIS:StudyPlan', url: `${insis.catalogUrl}plany.pl?fakulta=1;stud_plan=1` })],
		['calendars', () => ({ type: 'InSIS:AcademicSchedules' })],
		['timetables', () => ({ type: 'InSIS:FacultyTimetables' })],
		['timetable', () => ({ type: 'InSIS:FacultyTimetable', f_id: 1, name: 'FIS' })],
		[
			'calendar',
			() => ({
				type: 'InSIS:AcademicSchedule',
				insis_faculty_id: 1,
				insis_period_id: 1,
				faculty_ident: 'FIS',
				semester: 'LS',
				year: 2026,
				level: null,
				starts_at: '2026-02-01',
				ends_at: '2026-06-01'
			})
		]
	])('fails the %s job and sends nothing on', async (_name, job) => {
		stub.answer = answers.login
		expect(await work([job()])).toEqual({ done: 0, failed: 1, left: 0 })
		expect(queued.response).toEqual([])

		stub.answer = answers.ok
		redis.current.clear()
		expect(await work([job()])).toEqual({ done: 1, failed: 0, left: 0 })
		expect(queued.response.length).toBeGreaterThan(0)
	})

	it.each<[string, (page: string) => string]>([
		['the timetable lost a column', page => page.replace(/<th[^>]*>Výjimky<\/th>/, '')],
		['a label has another name', page => page.replace('Forma ukončení:', 'Zakončení:')],
		['the times are written in another way', page => page.replace(/(\d\d:\d\d)-(\d\d:\d\d<br)/g, '$1\u2013$2')]
	])('fails the course job and sends nothing on when %s', async (_name, change) => {
		stub.answer = changed(change)
		expect(await work([course(1)])).toEqual({ done: 0, failed: 1, left: 0 })
		expect(queued.response).toEqual([])
	})

	it('fails the job of a study plan without its mode of study, which the API could not store', async () => {
		stub.answer = changed(page => page.replace('Forma:', 'Druh studia:'))
		expect(await work([{ type: 'InSIS:StudyPlan', url: `${insis.catalogUrl}plany.pl?fakulta=1;stud_plan=1` }])).toEqual({ done: 0, failed: 1, left: 0 })
		expect(queued.response).toEqual([])
	})

	it('keeps the stored English texts when only the English page is broken', async () => {
		stub.answer = (req, res) => (req.url?.includes('jazyk=3') ? answers.login : answers.ok)(req, res)
		expect(await work([course(1)])).toEqual({ done: 1, failed: 0, left: 0 })
		expect(queued.response).toMatchObject([{ course: { ident: '1BP403', content_hash_en: null } }])
	})
})
