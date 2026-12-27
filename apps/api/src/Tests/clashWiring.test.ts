import type { CoursesFilter, Database, SelectedCourseUnitDTO } from '@kreditozrouti/types'
import type { DatabaseConnection, QueryResult } from 'kysely'
import { CourseFilterBuilder, resolveFilters } from '@kreditozrouti/core/course-search'
import OptimizerService from '@kreditozrouti/core/services/OptimizerService'
import { DummyDriver, Kysely, MysqlAdapter, MysqlIntrospector, MysqlQueryCompiler } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { buildSlotShape } from '@api/Jobs/ScraperResponseInSISCourseJob'
import { CourseCacheService } from '@api/Services/Course/CourseCacheService'
import { PublicMapper } from '@api/Services/V1/PublicMapper'

vi.mock('@api/clients', () => ({ redis: {}, mysql: {} }))

/** One class per course on Monday from 10:00 to 11:30, in the shape the database returns it. */
const monday = (course_id: number, overrides: object = {}) => ({
	course_id,
	semester: 'LS',
	year: 2026,
	unit_id: course_id * 10,
	id: course_id * 100,
	type: 'Přednáška',
	frequency: 'weekly',
	day: 'Pondělí',
	date: null,
	time_from: 600,
	time_to: 690,
	...overrides
})

function databaseWith(rows: unknown[]) {
	class Driver extends DummyDriver {
		override acquireConnection() {
			return Promise.resolve({ executeQuery: <R>() => Promise.resolve({ rows } as QueryResult<R>) } as DatabaseConnection)
		}
	}
	return new Kysely<Database>({
		dialect: {
			createAdapter: () => new MysqlAdapter(),
			createDriver: () => new Driver(),
			createIntrospector: kysely => new MysqlIntrospector(kysely),
			createQueryCompiler: () => new MysqlQueryCompiler()
		}
	})
}

describe('search without clashes', () => {
	const rows = [
		monday(1),
		monday(2, { frequency: 'odd_week' }),
		monday(3, { semester: 'ZS' }),
		monday(4, { day: null, date: '05.04.2027', frequency: 'single' })
	]
	const busy = { day: 'monday', time_from: 600, time_to: 690 } as const
	const clashing = async (time: object) => (await resolveFilters(databaseWith(rows), { exclude_times: [{ ...busy, ...time }] })).clashing_ids

	it('reads weeks, dates and semesters of both sides', async () => {
		expect(await clashing({})).toEqual([1, 2, 3, 4])
		// 5 April 2027 lies in week 14.
		expect(await clashing({ weeks: 'even' })).toEqual([1, 3, 4])
		expect(await clashing({ weeks: 'odd' })).toEqual([1, 2, 3])
		expect(await clashing({ period: { semester: 'LS', year: 2026 } })).toEqual([1, 2, 4])
	})

	it('leaves the clashing courses out of the result', () => {
		const sql = CourseFilterBuilder.buildFilterQuery(databaseWith([]), { clashing_ids: [7, 8] })
			.select('c1.id')
			.compile()
		expect(sql.sql).toMatch(/`c1`\.`id` not in \(\?, \?\)/)
		expect(sql.parameters).toEqual(expect.arrayContaining([7, 8]))
	})

	it('never takes the facets of another timetable from the cache', () => {
		const key = (time: object) => CourseCacheService.buildFacetCacheKey({ exclude_times: [{ ...busy, ...time }] } as CoursesFilter)
		const times = [{}, { weeks: 'odd' }, { date: new Date('2027-04-05') }, { course_id: 1 }, { period: { semester: 'LS', year: 2026 } }]
		expect(new Set(times.map(key)).size).toBe(times.length)
	})

	it('answers a timetable full of single dates quickly', async () => {
		const day = (i: number) => new Date(Date.UTC(2027, 1, 15 + (i % 90)))
		const many = Array.from({ length: 1500 }, (_, i) => monday(i + 1, { time_from: 450 + (i % 60) * 10, time_to: 540 + (i % 60) * 10 }))
		const times = Array.from({ length: 200 }, (_, i) => ({ date: day(i), time_from: 450 + i, time_to: 520 + i }))
		const start = performance.now()
		await resolveFilters(databaseWith(many), { exclude_times: times })
		expect(performance.now() - start).toBeLessThan(1000)
	})
})

describe('odd and even weeks', () => {
	const slot = { type: 'Přednáška', date: null, day: 'Pondělí', time_from: '10:00', time_to: '11:30', location: null }

	it.each([
		['Lichý týden', 'odd_week', 'odd'],
		['Sudý týden', 'even_week', 'even'],
		['Týdně', 'weekly', null]
	])('"%s" is stored, and partners get it in a field of its own', (label, frequency, weeks) => {
		const stored = buildSlotShape({ ...slot, frequency: label })
		expect(stored.frequency).toBe(frequency)
		expect(PublicMapper.slot({ ...stored, id: 1, unit_id: 1 } as unknown as Parameters<typeof PublicMapper.slot>[0])).toMatchObject({
			frequency: 'weekly',
			weeks
		})
	})

	it('reach the timetable the optimizer proposes', () => {
		const unit = { id: 1, course_id: 1, lecturer: null, capacity: null, note: null }
		const course = {
			id: 1,
			ident: '4IT101',
			semester: 'LS',
			year: 2026,
			units: [
				{ ...unit, slots: [{ id: 1, unit_id: 1, type: 'lecture', frequency: 'odd_week', day: 'monday', date: null, time_from: 600, time_to: 690 }] }
			]
		}
		const { full_candidates } = OptimizerService.run([course] as unknown as Parameters<typeof OptimizerService.run>[0], {
			course_ids: [1],
			constraints: {},
			mode: 'build'
		})
		expect(full_candidates[0].units[0]).toMatchObject<Partial<SelectedCourseUnitDTO>>({ weeks: 'odd' })
	})
})
