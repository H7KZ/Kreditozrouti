import type { CoursesFilter, StudyPlansFilter } from '@kreditozrouti/types'
import type { AddressInfo } from 'node:net'
import express, { Router } from 'express'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const stored = new Map<string, Buffer>()

vi.mock('@api/clients', () => ({
	redis: {
		getBuffer: (key: string) => Promise.resolve(stored.get(key) ?? null),
		set: () => Promise.resolve(null),
		eval: (_script: string, _keys: number, key: string, _state: string, value: Buffer) => Promise.resolve(stored.set(key, value)),
		info: () => Promise.resolve('used_memory:1\r\nmaxmemory:0\r\n')
	}
}))
vi.mock('@api/Config/Config', () => ({ default: { cacheDisabled: false } }))

const { withCache } = await import('../Middlewares/CacheMiddleware')
const { createCapacity } = await import('../Utils/capacity')
const { CourseCacheService } = await import('../Services/Course/CourseCacheService')
const { StudyPlanCacheService } = await import('../Services/StudyPlan/StudyPlanCacheService')

/** Two routers with the same inner path, mounted as the course and study plan searches are. */
const app = express()
let computed = 0
for (const name of ['courses', 'study_plans']) {
	const router = Router()
	router.post('/', express.json(), withCache(300), (req, res) => {
		computed++
		if ((req.body as { bad?: boolean }).bad) res.status(403).json({ error: name })
		else res.json({ from: name })
	})
	app.use(`/${name}`, router)
}
app.post(
	'/busy',
	express.json(),
	withCache(300),
	createCapacity({ slots: 2, maxWaitMs: 5000, answerWithinMs: 6000 })(async (_req, res) => {
		computed++
		await new Promise(resolve => setTimeout(resolve, 60))
		res.json({ from: 'busy' })
	})
)
const server = app.listen(0)
let base = ''

beforeAll(async () => {
	if (!server.listening) await new Promise(resolve => server.once('listening', resolve))
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => server.close())
beforeEach(() => {
	stored.clear()
	computed = 0
})

/** Answers are stored after they were sent. */
const entries = (count: number) => vi.waitFor(() => expect(stored.size).toBe(count))

async function search(route: string, body: object): Promise<unknown> {
	const response = await fetch(`${base}/${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
	return response.json()
}

describe('response cache', () => {
	it('keeps the answers of two routes apart when the bodies are equal', async () => {
		const body = { faculty_ids: ['FIS'], semesters: ['LS'] }

		expect(await search('study_plans', body)).toEqual({ from: 'study_plans' })
		expect(await search('courses', body)).toEqual({ from: 'courses' })
		await entries(2)
	})

	it('answers the same search from one entry, whatever the order of its keys', async () => {
		await search('courses', { limit: 20, exclude_times: [{ day: 'monday', time_from: 480 }] })
		await entries(1)

		expect(await search('courses', { exclude_times: [{ time_from: 480, day: 'monday' }], limit: 20 })).toEqual({ from: 'courses' })
		expect(computed).toBe(1)
	})
})

describe('many equal searches at once', () => {
	it('are computed only as often as the server works on requests at the same time', async () => {
		await Promise.all(Array.from({ length: 12 }, () => search('busy', { limit: 50 })))
		expect(computed).toBe(2)
	})
})

describe('answers from the cache', () => {
	const send = (body: object) => fetch(`${base}/courses`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

	it('have the status and content type of the computed ones', async () => {
		const first = await send({ limit: 1 })
		await entries(1)
		const second = await send({ limit: 1 })

		expect(computed).toBe(1)
		expect(second.status).toBe(200)
		expect(second.headers.get('content-type')).toBe(first.headers.get('content-type'))
		expect(await second.text()).toBe(await first.text())
	})

	it('never repeat an error', async () => {
		expect((await send({ bad: true })).status).toBe(403)
		expect((await send({ bad: true })).status).toBe(403)

		expect(computed).toBe(2)
		expect(stored.size).toBe(0)
	})
})

describe('facet cache keys', () => {
	const plans: StudyPlansFilter = { faculty_ids: ['FFU'], sort_by: 'ident', sort_dir: 'asc', limit: 0, offset: 0 }
	const planKey = (filter: Partial<StudyPlansFilter>) => StudyPlanCacheService.buildFacetCacheKey({ ...plans, ...filter })

	it.each([{ title: 'zzzz' }, { ids: [1] }, { idents: ['N-FU'] }])('separates study plan searches narrowed by %o', filter => {
		expect(planKey(filter)).not.toBe(planKey({}))
	})

	const course = (filter: Partial<CoursesFilter>) => CourseCacheService.buildFacetCacheKey({ limit: 20, offset: 0, ...filter })
	const time = { day: 'monday', time_from: 480, time_to: 570 } as const

	it.each(['include_times', 'exclude_times'] as const)('separates course searches that differ only in the date of %s', field => {
		const onDate = (date: string) => course({ [field]: [{ date: new Date(date), time_from: 480, time_to: 570 }] })

		expect(onDate('2027-03-01')).not.toBe(onDate('2027-03-02'))
	})

	it('separates two students who chose different parallels at the same time', () => {
		expect(course({ exclude_times: [{ ...time, slot_id: 1 }] })).not.toBe(course({ exclude_times: [{ ...time, slot_id: 2 }] }))
	})

	it('shares one entry between pages, sorting and the order of values', () => {
		const other = { ...time, day: 'friday' } as const

		expect(course({ languages: ['czech', 'english'], exclude_times: [time, other], offset: 20, sort_by: 'title' })).toBe(
			course({ exclude_times: [other, time], languages: ['english', 'czech'] })
		)
	})
})
