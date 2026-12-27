import type { Database } from '@kreditozrouti/types'
import type { CompiledQuery, DatabaseConnection, QueryResult } from 'kysely'
import { CourseQueryService } from '@kreditozrouti/core/course-search'
import OptimizerService from '@kreditozrouti/core/services/OptimizerService'
import { DummyDriver, Kysely, MysqlAdapter, MysqlIntrospector, MysqlQueryCompiler } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { StudyPlanQueryService } from '@api/Services/StudyPlan/StudyPlanQueryService'

const clients = vi.hoisted(() => ({ redis: {}, mysql: {} }))
vi.mock('@api/clients', () => clients)

const row = {
	id: 1,
	ident: '4IT101',
	title: 'Programování v Javě',
	title_cs: 'Programování v Javě',
	title_en: 'Programming in Java',
	ects: 6,
	mode_of_completion: 'zkouška',
	total: 1,
	level: 'bakalářský',
	languages: 'čeština',
	prerequisites: null,
	aims_of_the_course: 'A long text',
	last_modified_by: 'Jana Editor',
	literature_required_en: 'A long list'
}

/** A database that answers every question with the same course and remembers what it was asked. */
function databaseWith(rows: unknown[], units: unknown[] = []) {
	const asked: string[] = []
	class Driver extends DummyDriver {
		override acquireConnection() {
			return Promise.resolve({
				executeQuery: <R>(query: CompiledQuery) => {
					asked.push(query.sql)
					const table = /from `insis_courses_(units|assessments)`/.exec(query.sql)?.[1]
					return Promise.resolve({ rows: table ? (table === 'units' ? units : []) : rows } as QueryResult<R>)
				}
			} as DatabaseConnection)
		}
	}
	const db = new Kysely<Database>({
		dialect: {
			createAdapter: () => new MysqlAdapter(),
			createDriver: () => new Driver(),
			createIntrospector: kysely => new MysqlIntrospector(kysely),
			createQueryCompiler: () => new MysqlQueryCompiler()
		}
	})
	return { db, asked }
}

describe('course answers', () => {
	it('leave the syllabus texts out of a list and keep them in a detail', async () => {
		const { db } = databaseWith([row])
		const list = await CourseQueryService.getCoursesWithRelations(db, { detail: 'list' })
		const detail = await CourseQueryService.getCoursesWithRelations(db, {})

		expect(list.courses[0]).toMatchObject({ ident: '4IT101', mode_of_completion: 'exam' })
		expect(JSON.stringify(list.courses)).not.toContain('A long')
		expect(detail.courses[0]).toMatchObject({ aims_of_the_course: 'A long text', literature_required_en: 'A long list' })
	})

	it('do not name who edited the page in InSIS', async () => {
		const { db } = databaseWith([row])
		for (const detail of ['list', 'full'] as const) {
			const { courses } = await CourseQueryService.getCoursesWithRelations(db, { detail })
			expect(courses).toHaveLength(1)
			expect(JSON.stringify(courses)).not.toMatch(/last_modified_by|Jana Editor/)
		}
	})

	it('call a class on a single date single, also when it was stored as weekly', async () => {
		const slots = [
			{ id: 1, unit_id: 1, type: 'Přednáška', date: '10.10.2026', day: null, frequency: 'weekly' },
			{ id: 2, unit_id: 1, type: 'Přednáška', date: null, day: 'Pondělí', frequency: 'weekly' },
			{ id: 3, unit_id: 1, type: 'Přednáška', date: null, day: 'Pondělí', frequency: 'odd_week' }
		]
		const { db } = databaseWith([row], [{ id: 1, course_id: 1, slots }])
		const { courses } = await CourseQueryService.getCoursesWithRelations(db, {})

		expect(courses[0].units[0].slots.map(slot => slot.frequency)).toEqual(['single', 'weekly', 'odd_week'])
	})

	it('say what leaving out one course would bring, also when all courses of the page fit', async () => {
		const lecture = (id: number, time_from: number) => ({
			id,
			course_id: id,
			slots: [{ id, unit_id: id, type: 'Přednáška', date: null, day: 'Pondělí', frequency: 'weekly', time_from, time_to: time_from + 90 }]
		})
		const { db } = databaseWith([row, { ...row, id: 2, ident: '4IT115' }], [lecture(1, 480), lecture(2, 960)])
		const answer = await OptimizerService.optimize(db, { course_ids: [1, 2], constraints: {}, mode: 'build' })

		const idents = (candidate: { units: { courseIdent: string }[] }) => candidate.units.map(unit => unit.courseIdent)
		expect(answer.full_candidates.map(idents)).toEqual([['4IT101', '4IT115']])
		expect(answer.removal_candidates.map(candidate => [candidate.dropped_course.course_ident, idents(candidate)])).toEqual([
			['4IT101', ['4IT115']],
			['4IT115', ['4IT101']]
		])
	})

	it('name a course of the optimizer in the language it is taught in', async () => {
		const taught = {
			...row,
			id: 2,
			ident: '2IBQ20',
			title: 'International Finance',
			title_cs: 'Mezinárodní finance - anglicky',
			title_en: 'International Finance'
		}
		const lecture = { id: 1, course_id: 2, slots: [{ id: 1, unit_id: 1, type: 'Přednáška', day: 'Pondělí', time_from: 480, time_to: 570 }] }
		const { db } = databaseWith([taught], [lecture])
		const answer = await OptimizerService.optimize(db, { course_ids: [], explore_course_ids: [2], constraints: {}, mode: 'explore' })

		expect(answer.explore_results).toMatchObject([{ course_title: 'International Finance', course_title_cs: 'Mezinárodní finance - anglicky' }])
	})

	it('ask only for the names of the courses of a study plan', async () => {
		const { db, asked } = databaseWith([row])
		const [course] = await CourseQueryService.getCoursesByStudyPlan(db, [554])

		expect(asked[0]).not.toContain('*')
		expect(course?.mode_of_completion).toBe('exam')
	})

	it('ask only for what a list of study plans needs to know about their courses', async () => {
		const { db, asked } = databaseWith([row])
		clients.mysql = db
		await StudyPlanQueryService.getCoursesForPlanIds([554])

		expect(asked[0]).toContain('`spc`.`category`')
		expect(asked[0]).not.toMatch(/\*|created_at|updated_at/)
	})
})
