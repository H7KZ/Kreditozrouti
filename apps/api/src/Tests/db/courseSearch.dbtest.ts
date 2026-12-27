import type { CoursesFilter, Day, NewCourse, StudyPlansFilter } from '@kreditozrouti/types'
import { CourseFacetService, CourseQueryService } from '@kreditozrouti/core/course-search'
import { beforeAll, describe, expect, it } from 'vitest'
import { mysql } from '@api/clients'
import { StudyPlanQueryService } from '@api/Services/StudyPlan/StudyPlanQueryService'
import StudyPlanService from '@api/Services/StudyPlanService'
import { migrate } from './support'

const COURSES = 300
const PLANS = 120
const PAGE = 20

const course = (id: number, values: Partial<NewCourse> = {}): NewCourse => ({
	id,
	url: `https://example.test/${id}`,
	ident: `T${String(id).padStart(3, '0')}`,
	semester: 'ZS',
	year: 2026,
	...values
})

beforeAll(async () => {
	await migrate()
	await mysql
		.insertInto('insis_faculties')
		.values(['A', 'B'].map(id => ({ id })))
		.execute()
	// Few different values, as in the real catalogue: most rows are equal in every column that can be sorted by. A code
	// repeats too, because a course has a row for each semester.
	await mysql
		.insertInto('insis_courses')
		.values(
			Array.from({ length: COURSES }, (_, index) =>
				course(index + 1, {
					ident: `S${String(index % 100).padStart(3, '0')}`,
					title: `Title ${index % 5}`,
					ects: 3 + (index % 4),
					faculty_id: index % 2 ? 'A' : 'B'
				})
			)
		)
		.execute()
	await mysql
		.insertInto('insis_study_plans')
		.values(
			Array.from({ length: PLANS }, (_, index) => ({
				url: `https://example.test/plan/${index}`,
				ident: `P-${index % 30}`,
				title: `Plan ${index % 3}`,
				faculty_id: 'A',
				semester: index % 2 ? 'ZS' : 'LS',
				year: 2020 + (index % 4),
				mode_of_study: `mode ${index}`,
				level: 'bakalářský'
			}))
		)
		.execute()
	const plan = await mysql.selectFrom('insis_study_plans').select('id').orderBy('id').executeTakeFirstOrThrow()
	await mysql
		.insertInto('insis_study_plans_courses')
		.values(
			Array.from({ length: 100 }, (_, index) => ({
				study_plan_id: plan.id,
				course_id: index + 1,
				course_ident: `S${String(index).padStart(3, '0')}`,
				group: 'faculty_specific',
				category: 'compulsory'
			}))
		)
		.execute()
})

/** Every row of a list, read page by page as a visitor does. */
async function walk(page: (offset: number) => Promise<number[]>): Promise<number[]> {
	const seen: number[] = []
	for (let offset = 0; ; offset += PAGE) {
		const ids = await page(offset)
		if (ids.length === 0) return seen
		seen.push(...ids)
	}
}

const sorts: CoursesFilter['sort_by'][] = [undefined, 'ident', 'title', 'ects', 'faculty', 'year', 'semester', 'studolog']
const planSorts: (StudyPlansFilter['sort_by'] | undefined)[] = [undefined, 'ident', 'title', 'faculty_id', 'year', 'semester', 'level']

describe('pages of a sorted list hold every row once', () => {
	it.each(sorts.flatMap(sort_by => (['asc', 'desc'] as const).map(sort_dir => ({ sort_by, sort_dir }))))('courses by $sort_by $sort_dir', async sort => {
		const ids = await walk(offset => CourseQueryService.fetchPaginatedCourseIds(mysql, { ...sort, semesters: ['ZS'] }, PAGE, offset))
		expect([...ids].sort((a, b) => a - b)).toEqual(Array.from({ length: COURSES }, (_, index) => index + 1))
	})

	it.each(sorts)('courses of a study plan by %s', async sort_by => {
		const plan = await mysql.selectFrom('insis_study_plans').select('id').orderBy('id').executeTakeFirstOrThrow()
		const ids = await walk(offset => CourseQueryService.fetchPaginatedCourseIds(mysql, { sort_by, study_plan_ids: [plan.id], years: [2026] }, PAGE, offset))
		expect(new Set(ids).size).toBe(COURSES)
		expect(ids).toHaveLength(COURSES)
	})

	it.each(planSorts)('study plans by %s', async sort_by => {
		const ids = await walk(offset => StudyPlanQueryService.getPaginatedPlanIds({ sort_by }, PAGE, offset))
		expect(new Set(ids).size).toBe(PLANS)
		expect(ids).toHaveLength(PLANS)
	})
})

describe('the filter for completed courses', () => {
	const groups = (...required: string[][]) => JSON.stringify(required)

	beforeAll(async () => {
		await mysql
			.insertInto('insis_courses')
			.values([
				course(1001, { ident: 'FREE', year: 2030 }),
				course(1002, { ident: 'ONE_OF', year: 2030, required_course_groups: groups(['A1', 'A2']) }),
				course(1003, { ident: 'BOTH', year: 2030, required_course_groups: groups(['A1', 'A2'], ['B1']) }),
				course(1004, { ident: 'BANNED', year: 2030, excluded_after_course_idents: JSON.stringify(['A2']) })
			])
			.execute()
	})

	const offered = async (completed: string[]) => {
		const { courses, total } = await CourseQueryService.getCoursesWithRelations(mysql, { years: [2030], completed_course_idents: completed })
		expect(total).toBe(courses.length)
		return courses.map(found => found.ident).sort()
	}

	it('leaves out the finished course and those whose conditions it does not meet, where one of several alternatives is enough', async () => {
		expect(await offered(['A2'])).toEqual(['FREE', 'ONE_OF'])
		expect(await offered(['FREE', 'A1'])).toEqual(['BANNED', 'ONE_OF'])
		expect(await offered(['A1', 'B1'])).toEqual(['BANNED', 'BOTH', 'FREE', 'ONE_OF'])
	})

	it('changes nothing when no course is done', async () => {
		expect(await offered([])).toEqual(['BANNED', 'BOTH', 'FREE', 'ONE_OF'])
	})
})

describe('the filter for a time on a date', () => {
	const TUESDAY = '2031-10-07'
	const slots = {
		weekly: { day: 'Úterý', date: null },
		thatDay: { day: null, date: '07.10.2031' },
		weekLater: { day: null, date: '14.10.2031' },
		monday: { day: 'Pondělí', date: null }
	} as const

	beforeAll(async () => {
		for (const [index, [ident, when]] of Object.entries(slots).entries()) {
			const id = 2001 + index
			await mysql
				.insertInto('insis_courses')
				.values(course(id, { ident, year: 2031 }))
				.execute()
			const { insertId } = await mysql.insertInto('insis_courses_units').values({ course_id: id }).executeTakeFirstOrThrow()
			await mysql
				.insertInto('insis_courses_units_slots')
				.values({ unit_id: Number(insertId), type: 'Přednáška', time_from: 600, time_to: 690, ...when })
				.execute()
		}
	})

	const found = async (time: { day?: Day; date?: string }) => {
		const { courses } = await CourseQueryService.getCoursesWithRelations(mysql, {
			years: [2031],
			include_times: [{ ...time, time_from: 540, time_to: 720 }]
		})
		return courses.map(({ ident }) => ident).sort()
	}

	it('finds what is taught on that date', async () => {
		expect(await found({ date: TUESDAY })).toEqual(['thatDay', 'weekly'])
	})

	it('finds every date when only a weekday is asked for', async () => {
		expect(await found({ day: 'tuesday' })).toEqual(['thatDay', 'weekLater', 'weekly'])
	})
})

describe('what a filter finds, in which order, and what the facets count', () => {
	const TEST = 'Absolvování závěrečného testu'
	const PAPER = 'Vypracování semestrální práce'
	const PROJECT = 'Vypracování projektu'
	let plans: number[]

	beforeAll(async () => {
		await mysql
			.insertInto('insis_courses')
			.values(
				(
					[
						{ ident: 'F1', faculty_id: 'A', ects: 3, lecturers: 'Eva Malá|Jan Novák' },
						{ ident: 'F2', faculty_id: 'B', ects: 6 },
						{ ident: 'F3', faculty_id: 'A', ects: 6, lecturers: 'Petr Dvořák' },
						{ ident: 'F4', faculty_id: 'A', ects: 5 }
					] as const
				).map((values, index) => course(3001 + index, { ...values, semester: 'LS', year: 2032 }))
			)
			.execute()
		await mysql
			.insertInto('insis_courses_units')
			.values(['Ing. Jan Novák', 'Ing. Jan Novák|Eva Malá', '-'].map(lecturer => ({ course_id: 3002, lecturer })))
			.execute()
		await mysql
			.insertInto('insis_courses_assessments')
			.values(
				(
					[
						[3001, TEST],
						[3001, PAPER],
						[3002, TEST],
						[3003, PAPER],
						[3003, PROJECT],
						[3004, TEST]
					] as const
				).map(([course_id, method]) => ({ course_id, method, weight: 50 }))
			)
			.execute()

		// Plans of faculty A without courses.
		plans = (await mysql.selectFrom('insis_study_plans').select('id').orderBy('id').offset(1).limit(2).execute()).map(({ id }) => id)
		// F1 and F4 are in both plans, compulsory in one of them each.
		await mysql
			.insertInto('insis_study_plans_courses')
			.values(
				(
					[
						[plans[0], 3001, 'F1', 'elective'],
						[plans[0], 3002, 'F2', 'elective'],
						[plans[0], 3003, 'F3', 'language'],
						[plans[0], 3004, 'F4', 'compulsory'],
						[plans[1], 3001, 'F1', 'compulsory'],
						[plans[1], 3004, 'F4', 'elective']
					] as const
				).map(([study_plan_id, course_id, course_ident, category]) => ({ study_plan_id, course_id, course_ident, group: 'faculty_specific', category }))
			)
			.execute()
	})

	const search = async (filters: Partial<CoursesFilter>) => {
		const { courses, total } = await CourseQueryService.getCoursesWithRelations(mysql, { years: [2032], ...filters })
		expect(total).toBe(courses.length)
		return courses
	}
	const found = async (filters: Partial<CoursesFilter>) => (await search(filters)).map(({ ident }) => ident)

	it.each<[string, Partial<CoursesFilter>, string[]]>([
		['a faculty', { faculty_ids: ['A'] }, ['F1', 'F3', 'F4']],
		['another faculty', { faculty_ids: ['B'] }, ['F2']],
		['a lecturer of the course or of a class', { lecturers: ['Jan Novák'] }, ['F1', 'F2']],
		['a number of credits', { ects: [6] }, ['F2', 'F3']],
		['several numbers of credits', { ects: [3, 5] }, ['F1', 'F4']],
		['a kind of assessment', { assessment_methods: ['paper_project'] }, ['F1', 'F3']],
		['two kinds of assessment in one course', { assessment_methods: ['final_test', 'paper_project'] }, ['F1']]
	])('finds %s', async (_what, filters, idents) => {
		expect(await found(filters)).toEqual(idents)
	})

	it('finds a category of the study plan, by the best place a course has in the chosen plans', async () => {
		expect((await found({ study_plan_ids: [plans[0]], categories: ['elective'] })).sort()).toEqual(['F1', 'F2'])
		expect(await found({ study_plan_ids: plans, categories: ['elective'] })).toEqual(['F2'])
		expect(await found({ study_plan_ids: plans, categories: ['compulsory'] })).toEqual(['F1', 'F4'])
	})

	it('shows a course of two plans with the better of its categories', async () => {
		const courses = await search({ study_plan_ids: plans })
		expect(Object.fromEntries(courses.map(({ ident, study_plans }) => [ident, study_plans.map(({ category }) => category)]))).toEqual({
			F1: ['compulsory'],
			F2: ['elective'],
			F3: ['language'],
			F4: ['compulsory']
		})
	})

	it.each<[Partial<CoursesFilter>, string[]]>([
		[{ sort_by: 'ects', sort_dir: 'asc' }, ['F1', 'F4', 'F2', 'F3']],
		[{ sort_by: 'ects', sort_dir: 'desc' }, ['F2', 'F3', 'F4', 'F1']],
		[{ sort_by: 'ident', sort_dir: 'desc' }, ['F4', 'F3', 'F2', 'F1']],
		[{}, ['F1', 'F2', 'F3', 'F4']]
	])('sorts by %o', async (sort, idents) => {
		expect(await found(sort)).toEqual(idents)
	})

	it('puts the courses of the faculty of the study plan first', async () => {
		expect(await found({ study_plan_ids: [plans[0]] })).toEqual(['F1', 'F3', 'F4', 'F2'])
	})

	it('counts courses, each once', async () => {
		const facets = await CourseFacetService.computeAllFacets(mysql, { years: [2032], study_plan_ids: plans, limit: PAGE, offset: 0 })
		const counts = (items: { value: unknown; count: number }[]) => Object.fromEntries(items.map(({ value, count }) => [value, Number(count)]))
		expect(counts(facets.assessment_methods)).toEqual({ final_test: 3, paper_project: 2 })
		expect(counts(facets.lecturers)).toEqual({ 'Eva Malá': 2, 'Ing. Jan Novák': 1, 'Jan Novák': 1, 'Petr Dvořák': 1 })
		expect(counts(facets.faculties)).toEqual({ A: 3, B: 1 })
		expect(counts(facets.ects)).toEqual({ 3: 1, 5: 1, 6: 2 })
		expect(counts(facets.categories)).toEqual({ compulsory: 2, elective: 1, language: 1 })
	})
})

describe('filters that hold nothing real', () => {
	it('a sign that means any text in SQL is not a language', async () => {
		await mysql
			.insertInto('insis_courses')
			.values(course(9201, { languages: 'čeština|angličtina' }))
			.execute()
		expect(await CourseQueryService.fetchPaginatedCourseIds(mysql, { languages: ['angličtina'] }, 50, 0)).toEqual([9201])
		for (const languages of [['%'], ['_'], ['a%a']]) expect(await CourseQueryService.fetchPaginatedCourseIds(mysql, { languages }, 50, 0)).toEqual([])
	})

	it('an empty list of course ids next to codes counts the same plans as the search finds', async () => {
		const filters = { has_course_ids: [], has_course_idents: ['S001'], limit: PAGE, offset: 0, sort_by: 'ident', sort_dir: 'asc' } as const
		const { years } = await StudyPlanService.getStudyPlanFacets({ ...filters, has_course_ids: [], has_course_idents: ['S001'] })
		expect(years.reduce((sum, { count }) => sum + count, 0)).toBe(1)
	})
})

describe('searching in the texts of courses', () => {
	const found = (search: string) => CourseQueryService.fetchPaginatedCourseIds(mysql, { search }, 50, 0)

	beforeAll(async () => {
		await mysql
			.insertInto('insis_courses')
			.values([
				course(9101, { title: 'Programování v C++', title_cs: 'Programování v C++' }),
				course(9102, { title: 'Slevy 50 %', title_cs: 'Slevy 50 %' }),
				course(9111, { ident: 'X1', title: 'Úvod do AI', title_cs: 'Úvod do AI' }),
				course(9112, { ident: 'X2', title: 'Training', title_en: 'Training' }),
				course(9113, { ident: 'X3', title: 'Psaní', title_cs: 'Psaní', course_contents: 'Nástroje (AI) a jejich meze' }),
				course(9114, { ident: 'X4', title: 'Letectví', title_cs: 'Letectví', course_contents: 'Air traffic, brain drain' }),
				course(9116, { ident: '9ZZ101', title: 'Základy', title_cs: 'Základy' }),
				course(9117, { ident: '1AA101', title: 'Navazuje', title_cs: 'Navazuje na 9ZZ101', course_contents: 'Rozvíjí 9ZZ101 a 9ZZ101' }),
				course(9115, { ident: 'X5', title: 'Návrh', title_cs: 'Návrh', learning_outcomes: 'Rozumí psaní textů pro AI' })
			])
			.execute()
	})

	it.each(['%% prog', 'prog %', "o'clock", 'a & b | prog', 'prog\\', 'prog;', '+-prog', '{prog}', 'prog, v', '...', '%', '"', '\\'])(
		'answers %j',
		async search => {
			await expect(found(search)).resolves.toBeDefined()
		}
	)

	it('finds a course by a word between signs', async () => {
		expect(await found('%% (programování), !')).toEqual([9101])
	})

	it('finds a word of two letters in the texts as a whole word, and every name that holds it', async () => {
		expect(await found('AI')).toEqual([9111, 9113, 9115, 9112])
		expect(await found('psaní ai')).toEqual([9113, 9115])
	})

	it.each(['AI', 'Training', 'Programování v C++', 'x1', 'title 1'])('never finds less than the search by name does: %s', async text => {
		const named = await CourseQueryService.fetchPaginatedCourseIds(mysql, { title: text }, 500, 0)
		expect(named.length).toBeGreaterThan(0)
		expect(await CourseQueryService.fetchPaginatedCourseIds(mysql, { search: text }, 500, 0)).toEqual(expect.arrayContaining(named))
	})

	it('counts what it finds, also next to the filters', async () => {
		const filters = { search: 'AI', semesters: ['ZS'], limit: PAGE, offset: 0 } satisfies Partial<CoursesFilter>
		expect((await CourseQueryService.getCoursesWithRelations(mysql, filters)).total).toBe(4)
		const { years } = await CourseFacetService.computeAllFacets(mysql, filters)
		expect(years).toEqual([{ value: 2026, count: 4 }])
	})

	it.each(['9ZZ101', '9 zz 101'])('puts the course of the searched code before one that only names it: %s', async code => {
		expect((await found(code))[0]).toBe(9116)
	})

	it('finds a course by a name too short for the index', async () => {
		expect(await found('C++')).toEqual([9101])
		expect(await found('%%')).toEqual([])
		expect(await found('0 %')).toEqual([9102])
	})
})
