import type { CoursesFilter, Database } from '@kreditozrouti/types'
import type { CompiledQuery, QueryResult } from 'kysely'
import { CourseFacetService, CourseQueryService } from '@kreditozrouti/core/course-search'
import { DummyDriver, Kysely, MysqlAdapter, MysqlIntrospector, MysqlQueryCompiler } from 'kysely'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const queries: CompiledQuery[] = []
let rows: unknown[] = []

/** Records every query and answers it with `rows`. */
class RecordingDriver extends DummyDriver {
	override acquireConnection() {
		return Promise.resolve({
			executeQuery: <R>(query: CompiledQuery) => {
				queries.push(query)
				return Promise.resolve({ rows } as QueryResult<R>)
			},
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			streamQuery: async function* () {}
		})
	}
}

const db = new Kysely<Database>({
	dialect: {
		createAdapter: () => new MysqlAdapter(),
		createDriver: () => new RecordingDriver(),
		createIntrospector: kysely => new MysqlIntrospector(kysely),
		createQueryCompiler: () => new MysqlQueryCompiler()
	}
})

const failed = new Map<string, number>()
const redis = {
	zadd: (_key: string, score: number, member: string) => Promise.resolve(void failed.set(member, score)),
	zremrangebyscore: (_key: string, _min: number, max: number) => Promise.resolve([...failed].forEach(([ident, at]) => at <= max && failed.delete(ident))),
	zrange: () => Promise.resolve([...failed.keys()])
}

vi.doMock('@api/clients', () => ({ mysql: db, redis }))
const { StudologRatingStore } = await import('../Services/StudologRatingStore')

const PERIODS = [{ semester: 'LS' as const, year: 2026 }]

beforeEach(() => {
	queries.length = 0
	rows = []
	failed.clear()
})

describe('StudologRatingStore', () => {
	it('keeps a rating for 7 days at most, as agreed with Studolog, and refreshes it before that', async () => {
		await StudologRatingStore.deleteExpired()
		await StudologRatingStore.findDue(PERIODS, 10)

		expect(queries[0].sql).toBe('delete from `studolog_ratings` where `checked_at` < CURRENT_TIMESTAMP - INTERVAL 7 DAY')
		expect(queries[1].sql).toContain('(`r`.`ident` is null or `r`.`checked_at` < CURRENT_TIMESTAMP - INTERVAL 6 DAY)')
		expect(queries[1].sql).toContain('order by `r`.`checked_at` asc')
	})

	it('leaves a failed course out for six hours', async () => {
		vi.useFakeTimers()
		await StudologRatingStore.markFailed('4IT101')
		await StudologRatingStore.findDue(PERIODS, 10)
		expect(queries[0].sql).toContain('`c`.`ident` not in (?)')
		expect(queries[0].parameters).toContain('4IT101')

		vi.advanceTimersByTime(6 * 3_600_000)
		await StudologRatingStore.findDue(PERIODS, 10)
		expect(queries[1].sql).not.toContain('not in')
		vi.useRealTimers()
	})

	it('tells a course without a rating from one that was never looked up', async () => {
		rows = [
			{ ident: 'A', score: null, difficulty: null },
			{ ident: 'B', score: null, difficulty: 'lehké' }
		]
		expect([...(await StudologRatingStore.find(['A', 'B', 'C']))]).toEqual([
			['A', null],
			['B', { score: null, difficulty: 'lehké' }]
		])
	})
})

/** The job that deletes old ratings may not run, so no query may rely on it. */
const ONLY_FRESH = /`?checked_at`? >= CURRENT_TIMESTAMP - INTERVAL 7 DAY/

describe('ratings older than 7 days', () => {
	const filters: CoursesFilter = { limit: 20, offset: 0 }

	it('are not shown', async () => {
		await StudologRatingStore.find(['A'])
		expect(queries[0].sql).toMatch(ONLY_FRESH)
	})

	it.each<[string, CoursesFilter]>([
		['score', { ...filters, studolog_min_score: 4 }],
		['difficulty', { ...filters, studolog_difficulties: ['lehké'] }],
		['order', { ...filters, sort_by: 'studolog' }]
	])('do not count for the %s', async (_name, filter) => {
		await CourseQueryService.fetchPaginatedCourseIds(db, filter, 20, 0)
		expect(queries[0].sql).toMatch(ONLY_FRESH)
	})

	it('are not counted as a difficulty to choose', async () => {
		await CourseFacetService.getStudologDifficultyFacet(db, filters)
		expect(queries[0].sql).toMatch(ONLY_FRESH)
	})
})

describe('ratings in the course search', () => {
	const filters: CoursesFilter = { limit: 20, offset: 0 }

	it.each([
		[undefined, 'desc'],
		['asc', 'asc'],
		['desc', 'desc']
	] as const)('sorts by rating (%s) with unrated courses last', async (sort_dir, direction) => {
		await CourseQueryService.fetchPaginatedCourseIds(db, { ...filters, sort_by: 'studolog', sort_dir }, 20, 0)
		expect(queries[0].sql).toMatch(new RegExp(`order by \\(SELECT.*\\) IS NULL, \\(SELECT.*\\) ${direction}, `))
	})

	it('lists difficulties from the easiest, unknown ones last', async () => {
		rows = ['brutální', 'těžké', 'lehké', 'dávačka'].map(value => ({ value, count: 1 }))
		const facet = await CourseFacetService.getStudologDifficultyFacet(db, filters)
		expect(facet.map(item => item.value)).toEqual(['dávačka', 'lehké', 'těžké', 'brutální'])
	})
})
