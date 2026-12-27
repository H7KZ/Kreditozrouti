import type { ResolvedCoursesFilter } from './resolveFilters.js'
import type { Database, KnownCampus } from '@kreditozrouti/types'
import type { Kysely, RawBuilder } from 'kysely'
import { AliasedExpression, Nullable, SelectQueryBuilder, sql } from 'kysely'
import {
	CourseAssessmentTable,
	CourseTable,
	CourseUnitSlotTable,
	CourseUnitTable,
	DayValues,
	StudologRatingTable,
	StudyPlanCourseTable
} from '@kreditozrouti/types'
import { ASSESSMENT_BUCKETS } from '../domain/assessment.js'
import { COMPLETION_NOT_STATED, INSIS_DAY_DENORM, LANGUAGE_DENORM, LEVEL_DENORM, MODE_OF_COMPLETION_DENORM } from '../domain/constants.js'
import { CAMPUS_LOCATION_PREFIXES, scheduledDay } from '../domain/timetable.js'
import { escapeLike, namedLike } from './courseText.js'
import { toBusyTime } from './timetableClash.js'

type QueryBuilder = SelectQueryBuilder<
	Database & { c1: CourseTable } & { cu1: Nullable<CourseUnitTable> } & { cus1: Nullable<CourseUnitSlotTable> } & {
		spc1: Nullable<StudyPlanCourseTable>
	} & {
		ca1: Nullable<CourseAssessmentTable>
	} & {
		found: Nullable<{ found_id: number; position: number }>
	},
	'c1' | 'cu1' | 'cus1' | 'spc1' | 'ca1' | 'found',
	object
>

/**
 * Builds the shared Kysely query for course search: adds the unit, slot, study plan and assessment joins that the
 * active filters need, and the WHERE predicates for each filter. Used by CourseFacetService and CourseQueryService.
 */
export class CourseFilterBuilder {
	/**
	 * Builds the base Kysely query for filtering courses, applying all necessary table joins
	 * and filter predicates.
	 *
	 * @param {ResolvedCoursesFilter} filters - Active filter criteria to apply.
	 * @param {string} [ignore] - The filter key to exclude for cross-filtering facet computation.
	 * @param {{ units?: boolean; slots?: boolean; studyPlan?: boolean }} [forceJoin={}] - Forces
	 *   inclusion of unit/slot/studyPlan joins even when filters don't require them (used by facet
	 *   fast-path overrides).
	 * @returns {QueryBuilder} Kysely query builder with joins and predicates applied.
	 */
	public static buildFilterQuery(
		db: Kysely<Database>,
		filters: ResolvedCoursesFilter,
		ignore?: string,
		forceJoin: { units?: boolean; slots?: boolean; studyPlan?: boolean; assessments?: boolean } = {}
	): QueryBuilder {
		const needsUnitsJoin = this.requiresUnitsJoin(filters, ignore) || forceJoin.units
		const needsSlotsJoin = this.requiresSlotsJoin(filters, ignore) || forceJoin.slots
		const needsStudyPlanJoin = this.requiresStudyPlanJoin(filters, ignore) || forceJoin.studyPlan
		const needsAssessmentsJoin = (!!filters.assessment_methods?.length && ignore !== 'assessment_methods') || forceJoin.assessments

		let query: QueryBuilder = db.selectFrom(`${CourseTable._table} as c1`)

		if (needsUnitsJoin || needsSlotsJoin) {
			query = query.leftJoin(`${CourseUnitTable._table} as cu1`, 'c1.id', 'cu1.course_id')
		}

		if (needsSlotsJoin) {
			query = query.leftJoin(`${CourseUnitSlotTable._table} as cus1`, 'cu1.id', 'cus1.unit_id')
		}

		if (needsStudyPlanJoin) {
			if (filters.study_plan_ids?.length) {
				// derived table picks the best-priority (group, category) per course
				// across the selected plans so each course has exactly one spc1 row.
				const inPeriod = this.isPeriodScoped(filters)
				query = query.leftJoin(
					this.buildBestSpcSubquery(filters.study_plan_ids, inPeriod ? 'course_ident' : 'course_id') as unknown as AliasedExpression<
						StudyPlanCourseTable,
						'spc1'
					>,
					inPeriod ? 'c1.ident' : 'c1.id',
					inPeriod ? 'spc1.course_ident' : 'spc1.course_id'
				)
			} else {
				query = query.leftJoin(`${StudyPlanCourseTable._table} as spc1`, 'c1.id', 'spc1.course_id')
			}
		}

		if (needsAssessmentsJoin) {
			query = query.leftJoin(`${CourseAssessmentTable._table} as ca1`, 'ca1.course_id', 'c1.id')
		}

		return this.applyAllFilters(db, query, filters, ignore)
	}

	/**
	 * @param {ResolvedCoursesFilter} filters - Active filter criteria.
	 * @param {string} [ignore] - Filter key to skip (used for cross-filtering).
	 * @returns {boolean} true when lecturers filter is active and not ignored.
	 */
	public static requiresUnitsJoin(filters: ResolvedCoursesFilter, ignore?: string): boolean {
		return !!filters.lecturers?.length && ignore !== 'lecturers'
	}

	/**
	 * @param {ResolvedCoursesFilter} filters - Active filter criteria.
	 * @param {string} [ignore] - Filter key to skip (used for cross-filtering).
	 * @returns {boolean} true when a campus or include_times filter is active and not ignored.
	 */
	public static requiresSlotsJoin(filters: ResolvedCoursesFilter, ignore?: string): boolean {
		return (!!filters.campuses?.length && ignore !== 'campuses') || (!!filters.include_times?.length && ignore !== 'include_times')
	}

	/** Weekday of the joined slot as the InSIS label. A slot on a single date stores no weekday, so it comes from the date. */
	public static slotDay(): RawBuilder<string | null> {
		const labels = DayValues.map(day => sql.lit(INSIS_DAY_DENORM[day]))
		return sql`COALESCE(cus1.day, ELT(WEEKDAY(STR_TO_DATE(cus1.date, '%d.%m.%Y')) + 1, ${sql.join(labels)}))`
	}

	/** Pattern for the joined slot's location, matching what `getCampus` does with the same prefixes. */
	public static campusLocationPattern(campuses: readonly KnownCampus[]): RawBuilder<string> {
		const prefixes = campuses.flatMap(campus => CAMPUS_LOCATION_PREFIXES[campus])
		return sql.lit(`^[[:space:]]*(${prefixes.join('|')})([.[:space:]-]|$)`)
	}

	/**
	 * @param {ResolvedCoursesFilter} filters - Active filter criteria.
	 * @param {string} [ignore] - Filter key to skip (used for cross-filtering).
	 * @returns {boolean} true when study_plan_ids, groups, or categories filter is active and not ignored.
	 */
	public static requiresStudyPlanJoin(filters: ResolvedCoursesFilter, ignore?: string): boolean {
		return (
			(!!filters.study_plan_ids?.length && ignore !== 'study_plan_ids') ||
			(!!filters.groups?.length && ignore !== 'groups') ||
			(!!filters.categories?.length && ignore !== 'categories')
		)
	}

	/**
	 * True when a search names study plans and a period. A plan lists course codes and links each to its newest course
	 * row, which may belong to another semester, so the rows of a period are then found by code instead of by link.
	 */
	public static isPeriodScoped(filters: ResolvedCoursesFilter): boolean {
		return !!filters.study_plan_ids?.length && (!!filters.semesters?.length || !!filters.years?.length)
	}

	/**
	 * Applies all active filter predicates to the given query builder.
	 *
	 * @param {QueryBuilder} query - The base Kysely query builder to extend.
	 * @param {ResolvedCoursesFilter} filters - Active filter criteria.
	 * @param {string} [ignore] - Filter key to skip (used for cross-filtering).
	 * @returns {QueryBuilder} Query builder with all active filter predicates applied.
	 */
	public static applyAllFilters(db: Kysely<Database>, query: QueryBuilder, filters: ResolvedCoursesFilter, ignore?: string) {
		// Identity filters
		if (filters.ids?.length && !['id', 'ids'].includes(ignore!)) {
			query = query.where('c1.id', 'in', filters.ids)
		}

		if (filters.idents?.length && !['ident', 'idents'].includes(ignore!)) {
			query = query.where(eb => eb.or(filters.idents!.map((v: string) => eb('c1.ident', 'like', `%${v}%`))))
		}

		if (filters.title?.trim()) {
			query = query.where(namedLike(filters.title))
		}

		// Academic period filters
		if (filters.semesters?.length && !['semester', 'semesters'].includes(ignore!)) {
			query = query.where('c1.semester', 'in', filters.semesters)
		}

		if (filters.years?.length && !['year', 'years'].includes(ignore!)) {
			query = query.where('c1.year', 'in', filters.years)
		}

		// Organizational filters
		if (filters.faculty_ids?.length && !['faculty_id', 'faculty_ids'].includes(ignore!)) {
			query = query.where('c1.faculty_id', 'in', filters.faculty_ids)
		}

		if (filters.levels?.length && !['level', 'levels'].includes(ignore!)) {
			// InSIS can name several levels in one value: "bakalářský: 3; magisterský navazující".
			const labels = filters.levels.map(v => (LEVEL_DENORM[v] ?? v).replace(/[^\p{L}\p{N} ]/gu, '.'))
			query = query.where(sql<boolean>`c1.level REGEXP ${`(^|; *)(${labels.join('|')})(:|;|$)`}`)
		}

		if (filters.languages?.length && !['language', 'languages'].includes(ignore!)) {
			const rawLanguages = filters.languages.map(v => LANGUAGE_DENORM[v] ?? v)
			query = query.where(eb => eb.or(rawLanguages.map((v: string) => eb('c1.languages', 'like', `%${escapeLike(v)}%`))))
		}

		if (filters.campuses?.length && ignore !== 'campuses') {
			query = query.where(sql<boolean>`cus1.location REGEXP ${this.campusLocationPattern(filters.campuses)}`)
		}

		// Time filters (only applied when slots join exists)
		if (filters.include_times?.length && !['include_times'].includes(ignore!)) {
			query = query.where(eb =>
				eb.or(
					filters.include_times!.map(toBusyTime).flatMap(wanted => {
						const day = scheduledDay(wanted)
						if (!day) return []
						return eb.and([
							eb(this.slotDay(), '=', INSIS_DAY_DENORM[day]),
							eb('cus1.time_from', '<', wanted.timeTo),
							eb('cus1.time_to', '>', wanted.timeFrom),
							...(wanted.date ? [eb.or([eb('cus1.date', 'is', null), eb('cus1.date', '=', wanted.date)])] : [])
						])
					})
				)
			)
		}

		if (filters.clashing_ids?.length) {
			query = query.where('c1.id', 'not in', filters.clashing_ids)
		}

		// Personnel filters
		if (filters.lecturers?.length && !['lecturers'].includes(ignore!)) {
			query = query.where(eb =>
				eb.or(filters.lecturers!.flatMap((v: string) => [eb('c1.lecturers', 'like', `%${v}%`), eb('cu1.lecturer', 'like', `%${v}%`)]))
			)
		}

		if (filters.study_plan_ids?.length && ignore !== 'study_plan_ids') {
			query = query.where('spc1.course_ident', 'is not', null)
		}

		if (filters.groups?.length && !['groups'].includes(ignore!)) {
			query = query.where('spc1.group', 'in', filters.groups)
		}

		if (filters.categories?.length && !['categories'].includes(ignore!)) {
			query = query.where('spc1.category', 'in', filters.categories)
		}

		// Course property filters
		if (filters.ects?.length && !['ects'].includes(ignore!)) {
			query = query.where('c1.ects', 'in', filters.ects)
		}

		if (filters.mode_of_completions?.length && !['mode_of_completion', 'mode_of_completions'].includes(ignore!)) {
			const rawModes = filters.mode_of_completions.map(v => MODE_OF_COMPLETION_DENORM[v] ?? v)
			query = query.where(eb =>
				eb.or([
					eb('c1.mode_of_completion', 'in', rawModes),
					...(filters.mode_of_completions!.includes(COMPLETION_NOT_STATED) ? [eb('c1.mode_of_completion', 'is', null)] : [])
				])
			)
		}

		if (filters.mode_of_deliveries?.length && !['mode_of_delivery', 'mode_of_deliveries'].includes(ignore!)) {
			query = query.where('c1.mode_of_delivery', 'in', filters.mode_of_deliveries)
		}

		if (filters.assessment_methods?.length && !['assessment_methods'].includes(ignore!)) {
			query = query.where(eb =>
				eb.and(
					filters.assessment_methods!.map(bucketKey => {
						const bucket = ASSESSMENT_BUCKETS.find(b => b.key === bucketKey)
						// fall back to literal string so legacy/unknown values don't silently drop
						const methods = bucket ? [...bucket.methods] : [bucketKey]
						return eb.or(
							methods.map(method =>
								eb.exists(
									eb
										.selectFrom(`${CourseAssessmentTable._table} as ca_filter`)
										.select(sql.lit(1).as('one'))
										.whereRef('ca_filter.course_id', '=', 'c1.id')
										.where('ca_filter.method', '=', method)
								)
							)
						)
					})
				)
			)
		}

		if (filters.studolog_min_score !== undefined || filters.studolog_difficulties?.length)
			query = query.where(sql<boolean>`c1.ident IN (SELECT ident FROM studolog_ratings WHERE checked_at >= CURRENT_TIMESTAMP - INTERVAL 7 DAY)`)

		// Rounded like the score people see, so a course shown with 4.5 passes a minimum of 4.5. Without the cast MySQL
		// rounds the binary value, and 4.45 becomes 4.4.
		if (filters.studolog_min_score !== undefined && ignore !== 'studolog_min_score') {
			const rated = db
				.selectFrom(`${StudologRatingTable._table} as sr`)
				.select('sr.ident')
				.where(sql<number>`ROUND(CAST(sr.score AS DECIMAL(20, 15)), 1)`, '>=', filters.studolog_min_score)
			query = query.where('c1.ident', 'in', rated)
		}

		if (filters.studolog_difficulties?.length && ignore !== 'studolog_difficulties') {
			const rated = db.selectFrom(`${StudologRatingTable._table} as sr`).select('sr.ident').where('sr.difficulty', 'in', filters.studolog_difficulties)
			query = query.where('c1.ident', 'in', rated)
		}

		// Availability filters
		if (filters.completed_course_idents?.length && !['completed_course_idents'].includes(ignore!)) {
			query = query.where('c1.ident', 'not in', filters.completed_course_idents)
			const completedJson = JSON.stringify(filters.completed_course_idents)
			query = query.where(
				sql<boolean>`(c1.required_course_groups IS NULL OR NOT EXISTS (
					SELECT 1 FROM JSON_TABLE(c1.required_course_groups, '$[*]' COLUMNS (one_of JSON PATH '$')) AS required
					WHERE NOT JSON_OVERLAPS(required.one_of, ${sql.val(completedJson)})
				))`
			)
			query = query.where(
				sql<boolean>`(c1.excluded_after_course_idents IS NULL OR NOT JSON_OVERLAPS(c1.excluded_after_course_idents, ${sql.val(completedJson)}))`
			)
		}

		if (filters.found_ids && ignore !== 'search') {
			// One parameter however many courses were found, and the place in the list is the order by relevance.
			const found = sql<{
				found_id: number
				position: number
			}>`JSON_TABLE(${JSON.stringify(filters.found_ids)}, '$[*]' COLUMNS (position FOR ORDINALITY, found_id INT PATH '$'))`
			query = query.innerJoin(found.as('found'), join => join.onRef('c1.id', '=', 'found.found_id'))
		}

		return query
	}

	/**
	 * Returns a Kysely raw SQL fragment for a derived table that yields the single best
	 * (group, category) row per course across the given study plans, keyed the way the caller joins it.
	 * Used as the spc1 join target so all downstream predicates see one row per course.
	 */
	private static buildBestSpcSubquery(studyPlanIds: number[], key: 'course_id' | 'course_ident') {
		const idList = sql.join(studyPlanIds.map(id => sql.lit(id)))
		return sql<{ course_id: number; course_ident: string; group: string; category: string }>`(
			SELECT course_id, course_ident, \`group\`, category
			FROM (
				SELECT course_id, course_ident, \`group\`, category,
					ROW_NUMBER() OVER (
						PARTITION BY ${sql.ref(key)}
						ORDER BY (
							CASE \`group\`
								WHEN 'field_specific_bachelor' THEN 0
								WHEN 'field_specific_master'   THEN 10
								WHEN 'faculty_specific'        THEN 20
								WHEN 'minor_specialization'    THEN 30
								WHEN 'university_wide'         THEN 40
							END
							+
							CASE category
								WHEN 'state_exam'         THEN 0
								WHEN 'compulsory'         THEN 1
								WHEN 'elective'           THEN 2
								WHEN 'language'           THEN 3
								WHEN 'physical_education' THEN 4
								WHEN 'beyond_scope'       THEN 5
								WHEN 'exchange_program'   THEN 6
								WHEN 'prohibited'         THEN 7
							END
						) ASC
					) AS rn
				FROM ${sql.table(StudyPlanCourseTable._table)}
				WHERE study_plan_id IN (${idList})
			) ranked
			WHERE rn = 1
		)`.as('spc1')
	}

	/**
	 * @param {ResolvedCoursesFilter} filters - The full filter object for the current request.
	 * @returns {boolean} true when any filter that reads other tables (times, lecturers, study
	 *   plan, ratings) is active.
	 */
	public static filtersRequireJoins(filters: ResolvedCoursesFilter): boolean {
		return (
			!!filters.campuses?.length ||
			!!filters.include_times?.length ||
			!!filters.clashing_ids?.length ||
			!!filters.lecturers?.length ||
			!!filters.study_plan_ids?.length ||
			!!filters.groups?.length ||
			!!filters.categories?.length ||
			!!filters.assessment_methods?.length ||
			filters.studolog_min_score !== undefined ||
			!!filters.studolog_difficulties?.length ||
			!!filters.found_ids
		)
	}
}
