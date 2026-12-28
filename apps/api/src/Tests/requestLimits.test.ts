import type { AddressInfo } from 'node:net'
import express from 'express'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyRedis, memory, stored } from './storedRedis'

vi.mock('@api/clients', async () => ({ ...(await import('./storedRedis')), mysql: {} }))
vi.mock('@api/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('@api/Context/LoggerAPIContext', () => ({ default: { add: vi.fn() } }))
const search = vi.hoisted(() => vi.fn(() => Promise.resolve({ courses: [], plans: [], total: 0 })))
vi.mock('@api/Services/CourseService', () => ({
	default: { getCoursesWithRelations: search, getCourseFacets: () => ({}), getCoursesByStudyPlan: () => search().then(() => []) }
}))
vi.mock('@api/Services/StudyPlanService', () => ({ default: { getStudyPlansWithRelations: search, getStudyPlanFacets: () => ({}) } }))
vi.mock('@api/Services/StudologService', () => ({ default: { getKnownStats: () => new Map() } }))
vi.mock('@kreditozrouti/core/services/OptimizerService', () => ({
	default: { optimize: () => search().then(() => ({ full_candidates: [], removal_candidates: [] })) },
	UnknownUnitsError: class extends Error {}
}))

const { default: CoursesController } = await import('../Controllers/Courses/CoursesController')
const { default: ICalCreateController } = await import('../Controllers/ICal/ICalCreateController')
const { default: OptimizeController } = await import('../Controllers/Optimize/OptimizeController')
const { default: ShareCreateController } = await import('../Controllers/Share/ShareCreateController')
const { default: StudyPlanCoursesController } = await import('../Controllers/StudyPlans/StudyPlanCoursesController')
const { default: StudyPlansController } = await import('../Controllers/StudyPlans/StudyPlansController')
const { ErrorHandler } = await import('../Handlers/ErrorHandler')
const { ParserJSONMiddleware } = await import('../Middlewares/ParserMiddleware')
const { LIMITS } = await import('../Config/limits')

const app = express()
app.set('trust proxy', 1)
app.use(ParserJSONMiddleware)
app.post('/courses', CoursesController)
app.post('/plans', StudyPlansController)
app.post('/plans/courses', StudyPlanCoursesController)
app.post('/optimize', OptimizeController)
app.post('/share', ShareCreateController)
app.post('/ical', ICalCreateController)
app.use(ErrorHandler)
const server = app.listen(0)
afterAll(() => void server.close())

const send = (path: string, body: unknown, address = '192.0.2.1') =>
	fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-forwarded-for': address },
		body: typeof body === 'string' ? body : JSON.stringify(body)
	})

const unit = {
	courseId: 1,
	courseIdent: '4IT101',
	courseTitle: 'Test',
	courseTitleCs: 'Test',
	courseTitleEn: 'Test',
	unitId: 1,
	unitType: 'lecture',
	slotId: 1,
	day: 'monday',
	timeFrom: 555,
	timeTo: 645
}
const calendar = {
	units: [unit],
	configs: [{ slotId: 1, title: 'Test', location: '', description: '' }],
	semesterStart: '2027-02-15',
	semesterEnd: '2027-05-14'
}

beforeEach(() => {
	emptyRedis()
	search.mockClear()
	vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 5000 })
})

describe('a list in a request', () => {
	const time = { day: 'monday', time_from: 500, time_to: 600 }
	const lists: [path: string, field: string, item: unknown, base?: object][] = [
		...['ids', 'years', 'study_plan_ids', 'ects'].map((field): [string, string, unknown] => ['/courses', field, 1]),
		...['idents', 'faculty_ids', 'levels', 'languages', 'lecturers', 'mode_of_completions', 'mode_of_deliveries', 'assessment_methods'].map(
			(field): [string, string, unknown] => ['/courses', field, 'x']
		),
		['/courses', 'completed_course_idents', '4IT101'],
		['/courses', 'semesters', 'LS'],
		['/courses', 'campuses', 'zizkov'],
		['/courses', 'groups', 'faculty_specific'],
		['/courses', 'categories', 'elective'],
		['/courses', 'include_times', time],
		['/courses', 'exclude_times', time],
		...['ids', 'years', 'has_course_ids'].map((field): [string, string, unknown] => ['/plans', field, 1]),
		...['idents', 'faculty_ids', 'levels', 'mode_of_studies', 'study_lengths', 'has_course_idents'].map((field): [string, string, unknown] => [
			'/plans',
			field,
			'x'
		]),
		['/plans', 'semesters', 'LS'],
		['/plans/courses', 'study_plan_ids', 1],
		['/optimize', 'course_ids', 1, { constraints: {} }],
		['/optimize', 'locked_unit_ids', 1, { course_ids: [1], constraints: {} }],
		['/optimize', 'explore_course_ids', 1, { course_ids: [1], constraints: {} }]
	]

	it.each(lists)('%s %s has a length that is refused before the search', async (path, field, item, base = {}) => {
		expect((await send(path, { ...base, [field]: [item] })).status).toBe(200)
		expect(search).toHaveBeenCalledTimes(1)

		expect((await send(path, { ...base, [field]: Array(1000).fill(item) })).status).toBe(403)
		expect(search).toHaveBeenCalledTimes(1)
	})

	it.each([
		['blackout_windows', time],
		['preferred_days', 'monday']
	])('the optimizer refuses too many %s', async (field, item) => {
		expect((await send('/optimize', { course_ids: [1], constraints: { [field]: [item] } })).status).toBe(200)
		expect((await send('/optimize', { course_ids: [1], constraints: { [field]: Array(1000).fill(item) } })).status).toBe(403)
	})

	it('can hold everything a student chooses', async () => {
		const body = {
			completed_course_idents: Array.from({ length: 300 }, (_, i) => `4IT${i}`),
			exclude_times: Array(200).fill(time),
			ids: Array.from({ length: 200 }, (_, i) => i + 1)
		}
		expect((await send('/courses', body)).status).toBe(200)
	})
})

describe('the answer to a wrong request', () => {
	it('stays small', async () => {
		for (const body of [{ ids: Array(60_000).fill('x') }, { completed_course_idents: Array(400).fill('x'.repeat(100)) }]) {
			const refused = await send('/courses', body)
			expect(refused.status).toBe(403)
			expect((await refused.text()).length).toBeLessThan(5000)
		}
	})

	it('blames the request when it is nested too deep', async () => {
		const nested = await send('/courses', `{"ids":${'['.repeat(100_000)}${']'.repeat(100_000)}}`)
		expect(nested.status).toBe(403)
		expect(await nested.json()).toMatchObject({ type: 'BAD_REQUEST' })
	})

	it('reads the nesting in the encoding that is parsed', async () => {
		// One byte of this sign is that of a quotation mark, so read as UTF-8 the brackets would stand inside a text.
		const body = `{"\u2200":${'['.repeat(1000)}${']'.repeat(1000)}}`
		const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/courses`
		const refused = await fetch(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json; charset=utf-16le' },
			body: Buffer.from(body, 'utf16le')
		})
		expect(refused.status).toBe(403)
		expect(await refused.json()).toMatchObject({ type: 'BAD_REQUEST' })

		const usual = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json; charset=UTF-8' }, body: '{}' })
		expect(usual.status).toBe(200)
	})

	it('takes brackets inside a text for text', async () => {
		expect((await send('/courses', { search: String.raw`\"${'[{'.repeat(50)}\\` })).status).toBe(200)
	})
})

describe('a stored timetable', () => {
	it.each([
		['/share', { units: [{ ...unit, lecturer: 'x'.repeat(10_000) }] }],
		['/share', { units: [{ ...unit, courseTitle: 'x'.repeat(10_000) }] }],
		['/share', { units: [] }],
		['/ical', { ...calendar, configs: [{ ...calendar.configs[0], description: 'x'.repeat(10_000) }] }],
		['/ical', { ...calendar, configs: [] }]
	])('%s holds no more than a timetable needs', async (path, body) => {
		expect((await send(path, body)).status).toBe(403)
		expect(stored.size).toBe(0)
	})

	it('has a daily size per visitor, shares and calendars together', async () => {
		const large = { units: Array(200).fill({ ...unit, courseTitle: 'x'.repeat(400) }) }
		const statuses: number[] = []
		for (let sent = 0; sent < LIMITS.storedPerDay.points * 1024; sent += JSON.stringify(large).length) statuses.push((await send('/share', large)).status)

		expect(statuses[0]).toBe(201)
		expect(statuses.at(-1)).toBe(429)
		expect(
			(await send('/ical', { ...calendar, configs: Array(200).fill({ slotId: 1, title: 'x'.repeat(400), location: '', description: '' }) })).status
		).toBe(429)
		expect((await send('/share', { units: [unit] }, '192.0.2.2')).status).toBe(201)
	})

	it('leaves the last part of Redis to the limits and the queues', async () => {
		memory.used = 86
		expect((await send('/share', { units: [unit] })).status).toBe(503)
		expect((await send('/ical', calendar)).status).toBe(503)
		expect(stored.size).toBe(0)
	})
})
