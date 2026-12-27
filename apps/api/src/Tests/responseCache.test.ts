import type { CoursesFilter, StudyPlansFilter } from '@kreditozrouti/types'
import type { AddressInfo } from 'node:net'
import express, { Router } from 'express'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const stored = new Map<string, string>()

vi.mock('@api/clients', () => ({
	redis: {
		get: (key: string) => Promise.resolve(stored.get(key) ?? null),
		set: (key: string, value: string) => Promise.resolve(stored.set(key, value))
	}
}))
vi.mock('@api/Config/Config', () => ({ default: { cacheDisabled: false } }))

const { withCache } = await import('../Middlewares/CacheMiddleware')
const { CourseCacheService } = await import('../Services/Course/CourseCacheService')
const { StudyPlanCacheService } = await import('../Services/StudyPlan/StudyPlanCacheService')

/** Two routers with the same inner path, mounted as the course and study plan searches are. */
const app = express()
for (const name of ['courses', 'study_plans']) {
	const router = Router()
	router.post('/', express.json(), withCache(300), (_req, res) => res.json({ from: name }))
	app.use(`/${name}`, router)
}
const server = app.listen(0)
let base = ''

beforeAll(async () => {
	if (!server.listening) await new Promise(resolve => server.once('listening', resolve))
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => server.close())
beforeEach(() => stored.clear())

async function search(route: string, body: object): Promise<unknown> {
	const response = await fetch(`${base}/${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
	return response.json()
}

describe('response cache', () => {
	it('keeps the answers of two routes apart when the bodies are equal', async () => {
		const body = { faculty_ids: ['FIS'], semesters: ['LS'] }

		expect(await search('study_plans', body)).toEqual({ from: 'study_plans' })
		expect(await search('courses', body)).toEqual({ from: 'courses' })
	})

	it('answers the same search from one entry, whatever the order of its keys', async () => {
		await search('courses', { limit: 20, exclude_times: [{ day: 'monday', time_from: 480 }] })
		await search('courses', { exclude_times: [{ time_from: 480, day: 'monday' }], limit: 20 })

		expect(stored.size).toBe(1)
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
