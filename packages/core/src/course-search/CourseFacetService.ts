import type { Course, CoursesFilter, Database, ExcludeMethods, FacetItem } from '@kreditozrouti/types'
import type { Kysely } from 'kysely'
import { sql } from 'kysely'
import { CourseTable, KnownCampusValues, StudologRatingTable } from '@kreditozrouti/types'
import { ASSESSMENT_BUCKETS } from '../domain/assessment.js'
import {
	INSIS_DAY_NORM,
	LANGUAGE_DENORM,
	LANGUAGE_NORM,
	LEVEL_DENORM,
	LEVEL_NORM,
	MODE_OF_COMPLETION_DENORM,
	MODE_OF_COMPLETION_NORM
} from '../domain/constants.js'
import { CourseFilterBuilder } from './CourseFilterBuilder.js'

/** Difficulties as Studolog writes them, from the easiest. */
const STUDOLOG_DIFFICULTIES = ['dávačka', 'lehké', 'střední', 'těžké', 'mordor']

/**
 * Computes the course search sidebar facets (value counts per filter dimension). Each facet applies every active
 * filter except its own, so the options shown keep reflecting what could still be picked.
 */
export class CourseFacetService {
	/**
	 * Forward-normalizes facet values using a norm map.
	 * Aggregates counts for values that map to the same key.
	 * Unknown values are preserved as-is (no silent data loss).
	 */
	static normalizeFacet(data: FacetItem[], norm: Record<string, string>): FacetItem[] {
		const map = new Map<string, number>()
		for (const row of data) {
			if (typeof row.value !== 'string') continue
			const key = norm[row.value] ?? row.value
			map.set(key, (map.get(key) ?? 0) + Number(row.count))
		}
		return Array.from(map.entries())
			.map(([value, count]) => ({ value, count }))
			.sort((a, b) => b.count - a.count)
	}

	/**
	 * Fires all facet dimension queries concurrently and returns the combined result.
	 *
	 * @param {CoursesFilter} filters - The full filter object for the current request.
	 * @returns Object with all facet dimensions computed in parallel.
	 */
	static async computeAllFacets(db: Kysely<Database>, filters: CoursesFilter) {
		const [
			faculties,
			days,
			campuses,
			lecturersRaw,
			languagesRaw,
			levelsRaw,
			semesters,
			years,
			groups,
			categories,
			ects,
			modesOfCompletionRaw,
			assessmentMethodsRaw,
			studologDifficulties,
			timeRange
		] = await Promise.all([
			this.getSimpleFacet(db, filters, 'faculty_id'),
			this.getDayFacet(db, filters),
			this.getCampusFacet(db, filters),
			this.getLecturerFacet(db, filters),
			this.getLanguageFacet(db, filters),
			this.getSimpleFacet(db, filters, 'level'),
			this.getSimpleFacet(db, filters, 'semester'),
			this.getSimpleFacet(db, filters, 'year'),
			this.getGroupFacet(db, filters),
			this.getCategoryFacet(db, filters),
			this.getSimpleFacet(db, filters, 'ects'),
			this.getSimpleFacet(db, filters, 'mode_of_completion'),
			this.getAssessmentMethodFacet(db, filters),
			this.getStudologDifficultyFacet(db, filters),
			this.getTimeRangeFacet(db, filters)
		])

		const lecturers = this.splitPipeDelimitedFacet(lecturersRaw, 50)
		const languages = this.normalizeFacet(this.splitPipeDelimitedFacet(languagesRaw), LANGUAGE_NORM)
		const levels = this.normalizeFacet(levelsRaw, LEVEL_NORM)
		const modes_of_completion = this.normalizeFacet(modesOfCompletionRaw, MODE_OF_COMPLETION_NORM)
		const assessment_methods = assessmentMethodsRaw

		return {
			faculties,
			days: this.normalizeFacet(days, INSIS_DAY_NORM),
			campuses,
			lecturers,
			languages,
			levels,
			semesters,
			years,
			groups,
			categories,
			ects,
			modes_of_completion,
			assessment_methods,
			studolog_difficulties: studologDifficulties,
			time_range: timeRange
		}
	}

	/**
	 * Computes a single facet dimension for a given Course table column.
	 * Uses a direct-table fast path when no joins are required; falls back to the full filtered
	 * query with joins otherwise.
	 *
	 * @param {CoursesFilter} filters - The full filter object for the current request.
	 * @param {keyof ExcludeMethods<Course>} column - A Course table column to facet on.
	 * @returns {Promise<FacetItem[]>} `{ value, count }[]` sorted by count desc. Uses direct-table
	 *   fast path when no joins are required.
	 */
	static async getSimpleFacet(db: Kysely<Database>, filters: CoursesFilter, column: keyof ExcludeMethods<Course>): Promise<FacetItem[]> {
		const needsComplexQuery = CourseFilterBuilder.filtersRequireJoins(filters)

		if (!needsComplexQuery) {
			// FAST PATH: Direct query on courses table only
			// Apply all filters EXCEPT the one we're computing (cross-filtering)
			return db
				.selectFrom(`${CourseTable._table} as c1`)
				.select(`c1.${column} as value`)
				.select(eb => eb.fn.count<number>('c1.id').as('count'))
				.where(`c1.${column}`, 'is not', null)
				.$if(!!filters.ids?.length && column !== 'id', q => q.where('c1.id', 'in', filters.ids!))
				.$if(!!filters.idents?.length && column !== 'ident', q =>
					q.where(eb => eb.or(filters.idents!.map((v: string) => eb('c1.ident', 'like', `%${v}%`))))
				)
				.$if(!!filters.title, q =>
					q.where(eb =>
						eb.or([
							eb('c1.title', 'like', `%${filters.title}%`),
							eb('c1.title_cs', 'like', `%${filters.title}%`),
							eb('c1.title_en', 'like', `%${filters.title}%`),
							eb('c1.ident', 'like', `%${filters.title}%`)
						])
					)
				)
				.$if(!!filters.faculty_ids?.length && column !== 'faculty_id', q => q.where('c1.faculty_id', 'in', filters.faculty_ids!))
				.$if(!!filters.semesters?.length && column !== 'semester', q => q.where('c1.semester', 'in', filters.semesters!))
				.$if(!!filters.years?.length && column !== 'year', q => q.where('c1.year', 'in', filters.years!))
				.$if(!!filters.levels?.length && column !== 'level', q => {
					const rawLevels = filters.levels!.map(v => LEVEL_DENORM[v] ?? v)
					return q.where('c1.level', 'in', rawLevels)
				})
				.$if(!!filters.ects?.length && column !== 'ects', q => q.where('c1.ects', 'in', filters.ects!))
				.$if(!!filters.mode_of_completions?.length && column !== 'mode_of_completion', q => {
					const rawModes = filters.mode_of_completions!.map(v => MODE_OF_COMPLETION_DENORM[v] ?? v)
					return q.where('c1.mode_of_completion', 'in', rawModes)
				})
				.$if(!!filters.mode_of_deliveries?.length && column !== 'mode_of_delivery', q =>
					q.where('c1.mode_of_delivery', 'in', filters.mode_of_deliveries!)
				)
				.$if(!!filters.languages?.length && column !== 'languages', q => {
					const rawLanguages = filters.languages!.map(v => LANGUAGE_DENORM[v] ?? v)
					return q.where(eb => eb.or(rawLanguages.map((v: string) => eb('c1.languages', 'like', `%${v}%`))))
				})
				.$if(!!filters.completed_course_idents?.length, q => q.where('c1.ident', 'not in', filters.completed_course_idents!))
				.groupBy(`c1.${column}`)
				.orderBy('count', 'desc')
				.execute() as unknown as Promise<FacetItem[]>
		}

		// SLOW PATH: Filters require joins - use the full filter query
		return CourseFilterBuilder.buildFilterQuery(db, filters, column)
			.select(`c1.${column} as value`)
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where(`c1.${column}`, 'is not', null)
			.groupBy(`c1.${column}`)
			.orderBy('count', 'desc')
			.execute() as unknown as Promise<FacetItem[]>
	}

	/**
	 * Returns day values from course_unit_slots. Always forces the slots join.
	 *
	 * @param {CoursesFilter} filters - The full filter object for the current request.
	 * @returns {Promise<FacetItem[]>} Day values from course_unit_slots; always forces slots join.
	 */
	// Always requires the slots join
	static async getDayFacet(db: Kysely<Database>, filters: CoursesFilter): Promise<FacetItem[]> {
		return CourseFilterBuilder.buildFilterQuery(db, filters, 'include_times', { slots: true })
			.select('cus1.day as value')
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where('cus1.day', 'is not', null)
			.groupBy('cus1.day')
			.orderBy('value')
			.execute()
	}

	/** Courses per campus. One with slots on both campuses counts for each; online and unknown rooms count for none. */
	static async getCampusFacet(db: Kysely<Database>, filters: CoursesFilter): Promise<FacetItem[]> {
		const items = await Promise.all(
			KnownCampusValues.map(async campus => {
				const row = await CourseFilterBuilder.buildFilterQuery(db, { ...filters, campuses: [campus] })
					.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
					.executeTakeFirst()
				return { value: campus, count: Number(row?.count ?? 0) }
			})
		)
		return items.filter(item => item.count > 0)
	}

	/**
	 * Returns COALESCE(unit.lecturer, course.lecturers) aggregated, limited to top 50.
	 * Always forces the units join.
	 *
	 * @param {CoursesFilter} filters - The full filter object for the current request.
	 * @returns COALESCE(unit.lecturer, course.lecturers) aggregated, limited to top 50.
	 *   Always forces units join.
	 */
	// Uses COALESCE to prefer unit-level lecturer when available
	static async getLecturerFacet(db: Kysely<Database>, filters: CoursesFilter) {
		return CourseFilterBuilder.buildFilterQuery(db, filters, 'lecturers', { units: true })
			.select(sql<string>`COALESCE(cu1.lecturer, c1.lecturers)`.as('value'))
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where(sql`COALESCE(cu1.lecturer, c1.lecturers)`, 'is not', null)
			.groupBy(sql`COALESCE(cu1.lecturer, c1.lecturers)`)
			.orderBy('count', 'desc')
			.limit(50)
			.execute()
	}

	/**
	 * Returns pipe-delimited language strings from courses. Split into individual entries in
	 * post-processing via splitPipeDelimitedFacet.
	 *
	 * @param {CoursesFilter} filters - The full filter object for the current request.
	 * @returns Pipe-delimited language strings from courses; split in post-processing via
	 *   splitPipeDelimitedFacet.
	 */
	// Pipe-delimited values handled in post-processing via splitPipeDelimitedFacet
	static async getLanguageFacet(db: Kysely<Database>, filters: CoursesFilter) {
		return CourseFilterBuilder.buildFilterQuery(db, filters, 'languages')
			.select('c1.languages as value')
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where('c1.languages', 'is not', null)
			.groupBy('c1.languages')
			.orderBy('count', 'desc')
			.execute()
	}

	/**
	 * Returns group values from study_plan_course rows.
	 * Returns empty array when no study_plan_ids filter is active.
	 *
	 * @param {CoursesFilter} filters - The full filter object for the current request.
	 * @returns {Promise<FacetItem[]>} Empty array when no study_plan_ids filter is active.
	 */
	// Only available when filtering by study_plan_ids
	static async getGroupFacet(db: Kysely<Database>, filters: CoursesFilter): Promise<FacetItem[]> {
		if (!filters.study_plan_ids?.length) return []
		return CourseFilterBuilder.buildFilterQuery(db, filters, 'groups', { studyPlan: true })
			.select('spc1.group as value')
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where('spc1.group', 'is not', null)
			.groupBy('spc1.group')
			.orderBy('value')
			.execute()
	}

	/**
	 * Returns category values from study_plan_course rows.
	 * Returns empty array when no study_plan_ids filter is active.
	 *
	 * @param {CoursesFilter} filters - The full filter object for the current request.
	 * @returns {Promise<FacetItem[]>} Empty array when no study_plan_ids filter is active.
	 */
	// Only available when filtering by study_plan_ids
	static async getCategoryFacet(db: Kysely<Database>, filters: CoursesFilter): Promise<FacetItem[]> {
		if (!filters.study_plan_ids?.length) return []
		return CourseFilterBuilder.buildFilterQuery(db, filters, 'categories', { studyPlan: true })
			.select('spc1.category as value')
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where('spc1.category', 'is not', null)
			.groupBy('spc1.category')
			.orderBy('value')
			.execute()
	}

	/**
	 * Returns assessment method values from course_assessments joined via ca1 alias.
	 * Always forces the assessments join.
	 *
	 * @param {CoursesFilter} filters - The full filter object for the current request.
	 * @returns {Promise<FacetItem[]>} Assessment method values; always forces assessments join.
	 */
	static async getAssessmentMethodFacet(db: Kysely<Database>, filters: CoursesFilter): Promise<FacetItem[]> {
		const raw = await CourseFilterBuilder.buildFilterQuery(db, filters, 'assessment_methods', { assessments: true })
			.select('ca1.method as value')
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where('ca1.method', 'is not', null)
			.groupBy('ca1.method')
			.orderBy('count', 'desc')
			.execute()

		const counts = new Map(raw.map(r => [r.value!, r.count]))

		return ASSESSMENT_BUCKETS.map(bucket => ({
			value: bucket.key,
			count: bucket.methods.reduce((sum, m) => sum + (counts.get(m) ?? 0), 0)
		}))
			.filter(b => b.count > 0)
			.sort((a, b) => b.count - a.count)
	}

	/** Courses per Studolog difficulty, from the easiest. A difficulty we do not know comes last. */
	static async getStudologDifficultyFacet(db: Kysely<Database>, filters: CoursesFilter): Promise<FacetItem[]> {
		const rows = await CourseFilterBuilder.buildFilterQuery(db, filters, 'studolog_difficulties')
			.innerJoin(`${StudologRatingTable._table} as sr1`, 'sr1.ident', 'c1.ident')
			.select('sr1.difficulty as value')
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where('sr1.difficulty', 'is not', null)
			.groupBy('sr1.difficulty')
			.execute()

		const rank = (item: FacetItem) => {
			const index = STUDOLOG_DIFFICULTIES.indexOf(String(item.value))
			return index === -1 ? STUDOLOG_DIFFICULTIES.length : index
		}
		return rows.sort((a, b) => rank(a) - rank(b))
	}

	/**
	 * Returns the min and max time values across all course unit slots matching the filters.
	 * Defaults to `{ min_time: 0, max_time: 1440 }` when no slots exist.
	 *
	 * @param {CoursesFilter} filters - The full filter object for the current request.
	 * @returns `{ min_time, max_time }` in minutes from midnight; defaults to `{ 0, 1440 }` when
	 *   no slots exist.
	 */
	static async getTimeRangeFacet(db: Kysely<Database>, filters: CoursesFilter) {
		const result = await CourseFilterBuilder.buildFilterQuery(db, filters, 'include_times', { slots: true })
			.select(eb => [eb.fn.min<number>('cus1.time_from').as('min_time'), eb.fn.max<number>('cus1.time_to').as('max_time')])
			.where('cus1.time_from', 'is not', null)
			.executeTakeFirst()

		return {
			min_time: result?.min_time ?? 0,
			max_time: result?.max_time ?? 1440
		}
	}

	/**
	 * Splits pipe-delimited facet values (e.g. "EN|CS") into individual entries, aggregates their
	 * counts, deduplicates, sorts by count descending, and optionally limits the result.
	 *
	 * @param {{ value: string | null; count: number }[]} data - Raw facet rows with pipe-delimited
	 *   value strings.
	 * @param {number} [limit] - Optional max entries to return after sorting.
	 * @returns {FacetItem[]} Deduplicated and aggregated FacetItem[].
	 */
	// Splits pipe-delimited facet values (e.g. "EN|CS") into individual entries and aggregates counts
	static splitPipeDelimitedFacet(data: { value: string | null; count: number }[], limit?: number): FacetItem[] {
		const map = new Map<string, number>()

		for (const row of data) {
			if (!row.value) continue

			const parts = row.value.split('|').filter(s => s.trim().length > 0)
			for (const part of parts) {
				const trimmed = part.trim()
				const currentCount = map.get(trimmed) ?? 0
				map.set(trimmed, currentCount + Number(row.count))
			}
		}

		const result = Array.from(map.entries())
			.map(([value, count]) => ({ value, count }))
			.sort((a, b) => b.count - a.count)

		return limit ? result.slice(0, limit) : result
	}
}
