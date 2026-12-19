import type { CoursesFilter, Database } from '@kreditozrouti/types'
import { CourseFilterBuilder } from '@kreditozrouti/core/course-search'
import { CAMPUS_LOCATION_PREFIXES, getCampus } from '@kreditozrouti/core/domain'
import { DummyDriver, Kysely, MysqlAdapter, MysqlIntrospector, MysqlQueryCompiler } from 'kysely'
import { describe, expect, it } from 'vitest'

const db = new Kysely<Database>({
	dialect: {
		createAdapter: () => new MysqlAdapter(),
		createDriver: () => new DummyDriver(),
		createIntrospector: kysely => new MysqlIntrospector(kysely),
		createQueryCompiler: () => new MysqlQueryCompiler()
	}
})

function sqlFor(filters: Partial<CoursesFilter>, ignore?: string) {
	return CourseFilterBuilder.buildFilterQuery(db, filters, ignore).select('c1.id').compile().sql
}

describe('campus filter', () => {
	it('matches the slot location and joins the slots', () => {
		const sql = sqlFor({ campuses: ['jizni-mesto'] })

		expect(sql).toMatch(/location REGEXP '[^']*\(JM\)/)
		expect(sql).toContain('as `cus1`')
	})

	it('is left out when the campus facet is computed', () => {
		expect(sqlFor({ campuses: ['jizni-mesto'] }, 'campuses')).not.toContain('REGEXP')
	})

	it('needs joins, so simple facets do not take the single-table path and ignore it', () => {
		expect(CourseFilterBuilder.filtersRequireJoins({ campuses: ['zizkov'], limit: 20, offset: 0 })).toBe(true)
	})
})

describe('getCampus', () => {
	it.each([
		['RB 101', 'zizkov'],
		['NB.350', 'zizkov'],
		['SB M 108', 'zizkov'],
		['Vencovského aula', 'zizkov'],
		['Likešova aula', 'zizkov'],
		['JM 190', 'jizni-mesto'],
		['JMX 1', 'unknown'],
		['ONLINE (FO)', 'unknown'],
		[null, 'unknown']
	])('%s is %s', (location, campus) => {
		expect(getCampus(location)).toBe(campus)
	})

	it('lists every prefix under one campus only', () => {
		const prefixes = Object.values(CAMPUS_LOCATION_PREFIXES).flat()
		expect(new Set(prefixes).size).toBe(prefixes.length)
	})
})
