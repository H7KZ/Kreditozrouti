import type { CoursesFilter, Database } from '@kreditozrouti/types'
import { CourseFacetService, CourseFilterBuilder, findClosedCourses } from '@kreditozrouti/core/course-search'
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

describe('time filter', () => {
	it('finds a class on a single date by the weekday of the date', () => {
		const sql = sqlFor({ include_times: [{ day: 'tuesday', time_from: 600, time_to: 700 }] })
		expect(sql).toMatch(/COALESCE\(cus1\.day, ELT\(WEEKDAY\(STR_TO_DATE\(cus1\.date, '%d\.%m\.%Y'\)\) \+ 1, .*'Úterý'/)
	})
})

describe('search by name or code', () => {
	const parameters = (title: string) => CourseFilterBuilder.buildFilterQuery(db, { title }).select('c1.id').compile().parameters

	it('needs every word, in any order, whatever the spaces around them', () => {
		expect(new Set(parameters('  statistika   základy '))).toEqual(new Set(['%statistika%', '%základy%']))
	})

	it('looks for no more than ten different words, because each one costs a scan', () => {
		const words = Array.from({ length: 50 }, (_, index) => `slovo${index}`)
		expect(new Set(parameters(`${words.join(' ')} ${words.join(' ')}`)).size).toBe(10)
	})

	it('finds a code written with spaces or dashes', () => {
		expect(parameters('4 IT 101')).toContain('%4IT101%')
		expect(parameters('4it-101')).toContain('%4it101%')
		expect(parameters('statistika 1')).not.toContain('%statistika1%')
	})

	it('takes wildcards literally', () => {
		expect(parameters('100%')).toContain(String.raw`%100\%%`)
	})

	it('ignores a search of spaces only', () => {
		expect(sqlFor({ title: '   ' })).not.toContain('like')
	})
})

describe('completion and level filters', () => {
	it('can ask for the courses InSIS states no completion for', () => {
		expect(sqlFor({ mode_of_completions: ['credit', 'not_stated'] })).toContain('`c1`.`mode_of_completion` is null')
		expect(sqlFor({ mode_of_completions: ['credit'] })).not.toContain('is null')
	})

	it('finds a course that names several levels', () => {
		const { sql, parameters } = CourseFilterBuilder.buildFilterQuery(db, { levels: ['master'] })
			.select('c1.id')
			.compile()
		expect(sql).toContain('c1.level REGEXP ?')
		const pattern = new RegExp(String(parameters[0]))
		expect(pattern.test('bakalářský: 3; magisterský navazující')).toBe(true)
		expect(pattern.test('bakalářský')).toBe(false)
	})

	it('counts such a course for each of its levels', () => {
		const facet = CourseFacetService.splitLevelFacet([
			{ value: 'bakalářský', count: 5 },
			{ value: 'bakalářský: 3; magisterský navazující', count: 2 }
		])
		expect(facet).toEqual([
			{ value: 'bachelor', count: 7 },
			{ value: 'master', count: 2 }
		])
	})
})

describe('completed courses', () => {
	const course = (id: number, ident: string, required: string[][] | null = null, excluded: string[] | null = null) => ({
		id,
		ident,
		required_course_groups: required,
		excluded_after_course_idents: excluded
	})
	const courses = [course(1, 'FREE'), course(2, 'ONE_OF', [['A1', 'A2']]), course(3, 'BOTH', [['A1', 'A2'], ['B1']]), course(4, 'BANNED', null, ['A2'])]

	it('close a course for its required groups, not because one of several alternatives is missing', () => {
		expect(findClosedCourses(courses, ['A2'])).toEqual([3, 4])
		expect(findClosedCourses(courses, ['a1', 'b1'])).toEqual([])
		expect(findClosedCourses(courses, ['FREE', 'A1'])).toEqual([1, 3])
	})

	it('leave the closed courses out of the search and of every count', () => {
		expect(sqlFor({ closed_ids: [1, 3] })).toContain('`c1`.`id` not in (?, ?)')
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
