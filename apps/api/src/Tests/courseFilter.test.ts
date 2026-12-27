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

describe('rating filters', () => {
	it('compare the rounded score, because that is the one people see', () => {
		expect(sqlFor({ studolog_min_score: 4 })).toMatch(/`ident` in \(select .*ROUND\(CAST\(sr\.score AS DECIMAL\(20, 15\)\), 1\) >= \?\)/)
	})

	it('leave the difficulty out when the difficulty facet is computed, but not the score', () => {
		const sql = sqlFor({ studolog_min_score: 4, studolog_difficulties: ['lehké'] }, 'studolog_difficulties')
		expect(sql).not.toContain('`sr`.`difficulty`')
		expect(sql).toContain('ROUND')
	})

	it('are not ignored by the simple facets', () => {
		expect(CourseFilterBuilder.filtersRequireJoins({ studolog_min_score: 4, limit: 20, offset: 0 })).toBe(true)
		expect(CourseFilterBuilder.filtersRequireJoins({ studolog_difficulties: ['lehké'], limit: 20, offset: 0 })).toBe(true)
	})
})

describe('study plan filter', () => {
	it('follows the linked rows when no period is given', () => {
		const sql = sqlFor({ study_plan_ids: [1] })
		expect(sql).toContain('`c1`.`id` = `spc1`.`course_id`')
		expect(sql).not.toContain('`c1`.`semester`')
	})

	it('matches by course code within a period, because the link may point at another semester', () => {
		const sql = sqlFor({ study_plan_ids: [1], semesters: ['LS'], years: [2026] })
		expect(sql).toContain('`c1`.`ident` = `spc1`.`course_ident`')
		expect(sql).toContain('PARTITION BY `course_ident`')
		expect(sql).toContain('`c1`.`semester` in')
		expect(sql).toContain('`c1`.`year` in')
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

describe('completed courses filter', () => {
	it('hides a course for its required groups, not because one of several alternatives is missing', () => {
		const sql = sqlFor({ completed_course_idents: ['2AJ212'] })
		expect(sql).toContain('JSON_TABLE(c1.required_course_groups')
		expect(sql).not.toContain('blocked_by_course_idents')
	})
})
