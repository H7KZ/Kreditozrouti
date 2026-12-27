import type { ResolvedCoursesFilter } from './resolveFilters.js'
import type { Course, CoursesFilter, Database, ExcludeMethods, FacetItem } from '@kreditozrouti/types'
import type { Kysely } from 'kysely'
import { sql } from 'kysely'
import { KnownCampusValues, StudologRatingTable } from '@kreditozrouti/types'
import { ASSESSMENT_BUCKETS } from '../domain/assessment.js'
import { COMPLETION_NOT_STATED, INSIS_DAY_NORM, LANGUAGE_NORM, MODE_OF_COMPLETION_NORM, splitLevels } from '../domain/constants.js'
import { CourseFilterBuilder } from './CourseFilterBuilder.js'
import { resolveFilters } from './resolveFilters.js'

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
	 * @param {CoursesFilter} requested - The full filter object for the current request.
	 * @returns Object with all facet dimensions computed in parallel.
	 */
	static async computeAllFacets(db: Kysely<Database>, requested: CoursesFilter) {
		const filters = await resolveFilters(db, requested)
		const [
			faculties,
			days,
			campuses,
			lecturers,
			languagesRaw,
			levelsRaw,
			semesters,
			years,
			groups,
			categories,
			ects,
			modes_of_completion,
			assessment_methods,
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
			this.getCompletionFacet(db, filters),
			this.getAssessmentMethodFacet(db, filters),
			this.getStudologDifficultyFacet(db, filters),
			this.getTimeRangeFacet(db, filters)
		])

		const languages = this.normalizeFacet(this.splitPipeDelimitedFacet(languagesRaw), LANGUAGE_NORM)
		const levels = this.splitLevelFacet(levelsRaw)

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

	/** Courses per value of one column of the course table. */
	static async getSimpleFacet(db: Kysely<Database>, filters: ResolvedCoursesFilter, column: keyof ExcludeMethods<Course>): Promise<FacetItem[]> {
		return CourseFilterBuilder.buildFilterQuery(db, filters, column)
			.select(`c1.${column} as value`)
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where(`c1.${column}`, 'is not', null)
			.groupBy(`c1.${column}`)
			.orderBy('count', 'desc')
			.execute() as unknown as Promise<FacetItem[]>
	}

	/** Courses per completion, with the ones InSIS states none for last. */
	static async getCompletionFacet(db: Kysely<Database>, filters: ResolvedCoursesFilter): Promise<FacetItem[]> {
		// Built first: an error thrown between two started queries would leave the first one without anybody waiting for it,
		// and Node ends the process when such a query fails.
		const withoutCompletion = CourseFilterBuilder.buildFilterQuery(db, filters, 'mode_of_completion')
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where('c1.mode_of_completion', 'is', null)
		const [stated, notStated] = await Promise.all([this.getSimpleFacet(db, filters, 'mode_of_completion'), withoutCompletion.executeTakeFirst()])
		const count = Number(notStated?.count ?? 0)
		return [...this.normalizeFacet(stated, MODE_OF_COMPLETION_NORM), ...(count > 0 ? [{ value: COMPLETION_NOT_STATED, count }] : [])]
	}

	/** Courses per level. A course for several levels counts for each of them. */
	static splitLevelFacet(data: FacetItem[]): FacetItem[] {
		const counts = new Map<string, number>()
		for (const { value, count } of data) {
			for (const level of splitLevels(String(value))) counts.set(level, (counts.get(level) ?? 0) + Number(count))
		}
		return [...counts].map(([value, count]) => ({ value, count })).sort((x, y) => y.count - x.count)
	}

	/**
	 * Returns day values from course_unit_slots. Always forces the slots join.
	 *
	 * @param {ResolvedCoursesFilter} filters - The full filter object for the current request.
	 * @returns {Promise<FacetItem[]>} Day values from course_unit_slots; always forces slots join.
	 */
	// Always requires the slots join
	static async getDayFacet(db: Kysely<Database>, filters: ResolvedCoursesFilter): Promise<FacetItem[]> {
		return CourseFilterBuilder.buildFilterQuery(db, filters, 'include_times', { slots: true })
			.select(CourseFilterBuilder.slotDay().as('value'))
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where(CourseFilterBuilder.slotDay(), 'in', Object.keys(INSIS_DAY_NORM))
			.groupBy('value')
			.orderBy('value')
			.execute()
	}

	/** Courses per campus. One with slots on both campuses counts for each; online and unknown rooms count for none. */
	static async getCampusFacet(db: Kysely<Database>, filters: ResolvedCoursesFilter): Promise<FacetItem[]> {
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
	 * Lecturers of the units, or of the course when its units name none. InSIS writes "-" for a unit without one. Counted
	 * here, not in SQL, because one lecturer can teach a course alone in one unit and with a colleague in another.
	 */
	static async getLecturerFacet(db: Kysely<Database>, filters: ResolvedCoursesFilter): Promise<FacetItem[]> {
		const rows = await CourseFilterBuilder.buildFilterQuery(db, filters, 'lecturers', { units: true })
			.select(['c1.id as course_id', sql<string>`COALESCE(NULLIF(TRIM(cu1.lecturer), '-'), c1.lecturers)`.as('names')])
			.distinct()
			.having(sql`names`, 'is not', null)
			.execute()

		const coursesOf = new Map<string, Set<number>>()
		for (const { course_id, names } of rows) {
			for (const name of names.split('|').map(part => part.trim())) {
				if (!name || name === '-') continue
				const courses = coursesOf.get(name)
				if (courses) courses.add(course_id)
				else coursesOf.set(name, new Set([course_id]))
			}
		}
		return [...coursesOf].map(([value, courses]) => ({ value, count: courses.size })).sort((a, b) => b.count - a.count)
	}

	/**
	 * Returns pipe-delimited language strings from courses. Split into individual entries in
	 * post-processing via splitPipeDelimitedFacet.
	 *
	 * @param {ResolvedCoursesFilter} filters - The full filter object for the current request.
	 * @returns Pipe-delimited language strings from courses; split in post-processing via
	 *   splitPipeDelimitedFacet.
	 */
	// Pipe-delimited values handled in post-processing via splitPipeDelimitedFacet
	static async getLanguageFacet(db: Kysely<Database>, filters: ResolvedCoursesFilter) {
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
	 * @param {ResolvedCoursesFilter} filters - The full filter object for the current request.
	 * @returns {Promise<FacetItem[]>} Empty array when no study_plan_ids filter is active.
	 */
	// Only available when filtering by study_plan_ids
	static async getGroupFacet(db: Kysely<Database>, filters: ResolvedCoursesFilter): Promise<FacetItem[]> {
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
	 * @param {ResolvedCoursesFilter} filters - The full filter object for the current request.
	 * @returns {Promise<FacetItem[]>} Empty array when no study_plan_ids filter is active.
	 */
	// Only available when filtering by study_plan_ids
	static async getCategoryFacet(db: Kysely<Database>, filters: ResolvedCoursesFilter): Promise<FacetItem[]> {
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
	 * Courses per kind of assessment. A search asks for every ticked kind at once, so each count already applies the
	 * ticked ones and says how many courses are left after ticking it too.
	 */
	static async getAssessmentMethodFacet(db: Kysely<Database>, filters: ResolvedCoursesFilter): Promise<FacetItem[]> {
		const row = await CourseFilterBuilder.buildFilterQuery(db, filters, undefined, { assessments: true })
			.select(
				ASSESSMENT_BUCKETS.map(bucket =>
					sql<number>`COUNT(DISTINCT CASE WHEN ca1.method IN (${sql.join([...bucket.methods])}) THEN c1.id END)`.as(bucket.key)
				)
			)
			.executeTakeFirst()

		return ASSESSMENT_BUCKETS.map(bucket => ({ value: bucket.key, count: Number(row?.[bucket.key] ?? 0) }))
			.filter(item => item.count > 0)
			.sort((a, b) => b.count - a.count)
	}

	/** Courses per Studolog difficulty, from the easiest. A difficulty we do not know comes last. */
	static async getStudologDifficultyFacet(db: Kysely<Database>, filters: ResolvedCoursesFilter): Promise<FacetItem[]> {
		const rows = await CourseFilterBuilder.buildFilterQuery(db, filters, 'studolog_difficulties')
			.innerJoin(`${StudologRatingTable._table} as sr1`, 'sr1.ident', 'c1.ident')
			.select('sr1.difficulty as value')
			.select(eb => eb.fn.count<number>('c1.id').distinct().as('count'))
			.where('sr1.difficulty', 'is not', null)
			.where('sr1.checked_at', '>=', sql<Date>`CURRENT_TIMESTAMP - INTERVAL 7 DAY`)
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
	 * @param {ResolvedCoursesFilter} filters - The full filter object for the current request.
	 * @returns `{ min_time, max_time }` in minutes from midnight; defaults to `{ 0, 1440 }` when
	 *   no slots exist.
	 */
	static async getTimeRangeFacet(db: Kysely<Database>, filters: ResolvedCoursesFilter) {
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
	 * counts, deduplicates, and sorts by count descending.
	 *
	 * @param {{ value: string | null; count: number }[]} data - Raw facet rows with pipe-delimited
	 *   value strings.
	 * @returns {FacetItem[]} Deduplicated and aggregated FacetItem[].
	 */
	// Splits pipe-delimited facet values (e.g. "EN|CS") into individual entries and aggregates counts
	static splitPipeDelimitedFacet(data: { value: string | null; count: number }[]): FacetItem[] {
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

		return result
	}
}
