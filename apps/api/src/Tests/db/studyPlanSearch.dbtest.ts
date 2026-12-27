import type { StudyPlansResponseDTO } from '@kreditozrouti/types'
import type { Request, Response } from 'express'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mysql } from '@api/clients'
import StudyPlansController from '@api/Controllers/StudyPlans/StudyPlansController'
import { migrate } from './support'

const COURSE = '4IT101'

const COURSES = [
	{ id: 1, ident: COURSE },
	{ id: 2, ident: '4EK201' }
]

/** Every plan of the list: faculty, level, year, and whether it lists the course. */
const PLANS = [
	['FIS', 'bakalářský', 2026, true],
	['FIS', 'bakalářský', 2025, true],
	['FIS', 'navazující magisterský', 2026, false],
	['FFU', 'bakalářský', 2026, true],
	['FFU', 'navazující magisterský', 2026, true],
	['NF', 'bakalářský', 2023, false],
	['NF', 'bakalářský', 2022, true]
] as const

beforeAll(async () => {
	await migrate()
	await mysql
		.insertInto('insis_faculties')
		.values(['FIS', 'FFU', 'NF'].map(id => ({ id })))
		.execute()
	await mysql
		.insertInto('insis_courses')
		.values(COURSES.map(({ id, ident }) => ({ id, ident, url: `https://example.test/${id}` })))
		.execute()
	for (const [index, [faculty_id, level, year, isListed]] of PLANS.entries()) {
		const { insertId } = await mysql
			.insertInto('insis_study_plans')
			.values({
				url: `https://example.test/plan/${index}`,
				ident: `P-${index}`,
				title: `Plan ${index}`,
				faculty_id,
				level,
				year,
				semester: 'ZS',
				mode_of_study: 'prezenční'
			})
			.executeTakeFirstOrThrow()
		for (const { id, ident } of COURSES.filter(({ ident }) => isListed || ident !== COURSE)) {
			await mysql
				.insertInto('insis_study_plans_courses')
				.values({ study_plan_id: Number(insertId), course_id: id, course_ident: ident, group: 'faculty_specific', category: 'compulsory' })
				.execute()
		}
	}
})
beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00'), toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

/** The answer of `POST /study_plans`, short: the plans, and the counts of each facet by value. */
async function search(body: object) {
	let answer: StudyPlansResponseDTO | undefined
	const res = { status: () => res, send: (sent: StudyPlansResponseDTO) => (answer = sent) }
	await StudyPlansController({ body } as Request, res as unknown as Response)
	const counts = (items: { value: unknown; count: number }[]) => Object.fromEntries(items.map(({ value, count }) => [value, Number(count)]))
	const { faculties, levels, years } = answer!.facets
	return {
		plans: answer!.data.map(plan => plan.ident),
		total: answer!.meta.total,
		faculties: counts(faculties),
		levels: counts(levels),
		years: counts(years)
	}
}

describe('the search for study plans', () => {
	it('offers the plans of the last four years unless other years are asked for', async () => {
		expect((await search({})).plans).toEqual(['P-0', 'P-1', 'P-2', 'P-3', 'P-4', 'P-5'])
		expect((await search({ years: [2022] })).plans).toEqual(['P-6'])
	})

	it('counts each facet as if its own filter was not set', async () => {
		const answer = await search({ faculty_ids: ['FIS'], levels: ['bakalářský'], years: [2026] })
		expect(answer).toEqual({
			plans: ['P-0'],
			total: 1,
			faculties: { FIS: 1, FFU: 1 },
			levels: { bakalářský: 1, 'navazující magisterský': 1 },
			years: { 2026: 1, 2025: 1 }
		})
	})

	it('does the same when it looks for the plans that list a course', async () => {
		const answer = await search({ has_course_idents: [COURSE], faculty_ids: ['FIS'], levels: ['bakalářský'], years: [2026] })
		expect(answer).toEqual({
			plans: ['P-0'],
			total: 1,
			faculties: { FIS: 1, FFU: 1 },
			levels: { bakalářský: 1 },
			years: { 2026: 1, 2025: 1 }
		})
		expect(await search({ has_course_idents: [COURSE], faculty_ids: ['FFU'] })).toMatchObject({ total: 2, faculties: { FIS: 2, FFU: 2 } })
	})

	it('counts a plan once that lists several of the courses', async () => {
		expect(await search({ has_course_idents: [COURSE, '4EK201'], years: [2026] })).toMatchObject({ total: 4, faculties: { FIS: 2, FFU: 2 } })
	})
})
