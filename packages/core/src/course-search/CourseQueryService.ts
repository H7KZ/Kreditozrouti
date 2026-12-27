import type { Course, CourseNameDTO, CoursesFilter, CourseTextsDTO, CourseWithRelations, Database } from '@kreditozrouti/types'
import type { Kysely } from 'kysely'
import { sql } from 'kysely'
import { jsonArrayFrom } from 'kysely/helpers/mysql'
import {
	CourseAssessmentTable,
	CourseTable,
	CourseUnitSlotTable,
	CourseUnitTable,
	FacultyTable,
	StudologRatingTable,
	StudyPlanCourseTable,
	StudyPlanTable
} from '@kreditozrouti/types'
import { INSIS_DAY_NORM, LANGUAGE_NORM, LEVEL_NORM, MODE_OF_COMPLETION_NORM, MODE_OF_DELIVERY_NORM } from '../domain/constants.js'
import { getSlotType } from '../domain/insis.js'
import { parsePrerequisites } from '../domain/prerequisites.js'
import { priorityOf } from '../domain/studyPlan.js'
import { CourseFilterBuilder } from './CourseFilterBuilder.js'
import { resolveFilters } from './resolveFilters.js'

const TEXT_FIELDS = [
	'required_work_experience',
	'aims_of_the_course',
	'learning_outcomes',
	'course_contents',
	'special_requirements',
	'guarantors',
	'last_modified_date',
	'study_load',
	'literature_required',
	'literature_recommended',
	'aims_of_the_course_en',
	'learning_outcomes_en',
	'course_contents_en',
	'special_requirements_en',
	'literature_required_en',
	'literature_recommended_en',
	'required_work_experience_en'
] as const satisfies readonly (keyof CourseTextsDTO)[]

/**
 * Loads course pages for search and detail views. Pagination runs on course ids, then units with slots, assessments
 * and study plan links are fetched in parallel and merged in memory.
 */
export class CourseQueryService {
	/**
	 * Retrieves a paginated list of courses enriched with all relations.
	 * Orchestrates count -> ID pagination -> parallel relation loads -> in-memory merge.
	 *
	 * @param {Partial<CoursesFilter>} requested - Partial filter criteria to apply.
	 * @param {number} [limit=20] - Maximum number of courses to return.
	 * @param {number} [offset=0] - Number of courses to skip for pagination.
	 * @returns {Promise<{ courses: CourseWithRelations[]; total: number }>} Courses enriched with
	 *   faculty, units (with slots), assessments, and study plan membership, plus total match count.
	 */
	static async getCoursesWithRelations(
		db: Kysely<Database>,
		requested: Partial<CoursesFilter>,
		limit = 20,
		offset = 0
	): Promise<{
		courses: CourseWithRelations[]
		total: number
	}> {
		if (limit <= 0) return { courses: [], total: 0 }
		const filters = await resolveFilters(db, requested)

		// 1. Count total matching courses
		const total = await this.countFilteredCourses(db, requested)
		if (total === 0) return { courses: [], total: 0 }

		// 2. Fetch paginated course IDs only
		const courseIds = await this.fetchPaginatedCourseIds(db, requested, limit, offset)
		if (courseIds.length === 0) return { courses: [], total }

		// 3. Load all relations in parallel
		const [courses, faculties, units, assessments, studyPlans] = await Promise.all([
			this.fetchCoursesByIds(db, courseIds),
			this.fetchFacultiesByCourseIds(db, courseIds),
			this.fetchUnitsWithSlotsByCourseIds(db, courseIds),
			this.fetchAssessmentsByCourseIds(db, courseIds),
			filters.study_plan_ids?.length ? this.fetchStudyPlanCoursesByCourseIds(db, courseIds, filters.study_plan_ids) : Promise.resolve([])
		])

		// 4. Merge relations in-memory
		const facultyMap = new Map(faculties.map(f => [f.id, f]))
		const unitsMap = this.groupBy(units, 'course_id')
		const assessmentsMap = this.groupBy(assessments, 'course_id')
		const studyPlansMap = this.groupBy(studyPlans, 'course_id')

		const enrichedCourses = courses.map(course => ({
			...course,
			// Read from the text each time: stored codes are only as good as the parser that ran when the page last changed.
			...parsePrerequisites(course.prerequisites, course.recommended_programmes),
			mode_of_completion: MODE_OF_COMPLETION_NORM[course.mode_of_completion ?? ''] ?? course.mode_of_completion ?? null,
			languages: CourseQueryService.normalizePipeField(course.languages, LANGUAGE_NORM),
			level: LEVEL_NORM[course.level ?? ''] ?? course.level ?? null,
			mode_of_delivery: CourseQueryService.normalizeModeOfDelivery(course.mode_of_delivery),
			faculty: course.faculty_id ? (facultyMap.get(course.faculty_id) ?? null) : null,
			units: unitsMap.get(course.id) ?? [],
			assessments: assessmentsMap.get(course.id) ?? [],
			study_plans: studyPlansMap.get(course.id) ?? []
		}))
		// The name of the InSIS editor is stored, but nobody needs it here.
		for (const course of enrichedCourses) delete (course as Partial<Course>).last_modified_by
		if (filters.detail === 'list') for (const course of enrichedCourses) for (const field of TEXT_FIELDS) delete (course as Partial<CourseTextsDTO>)[field]

		return { courses: enrichedCourses as unknown as CourseWithRelations[], total }
	}

	/**
	 * Fetches the names of the courses of the given study plans, the latest version of each. A plan has up to a thousand
	 * courses, so nothing else of them is sent.
	 *
	 * @param {number[]} studyPlanIds - Study plan IDs to filter by.
	 * @returns {Promise<CourseNameDTO[]>} One row per course code.
	 */
	static async getCoursesByStudyPlan(db: Kysely<Database>, studyPlanIds: number[]): Promise<CourseNameDTO[]> {
		const rows = await db
			.selectFrom(`${CourseTable._table} as c1`)
			.innerJoin(`${StudyPlanCourseTable._table} as spc1`, 'c1.id', 'spc1.course_id')
			.select(['c1.id', 'c1.ident', 'c1.title', 'c1.title_cs', 'c1.title_en', 'c1.ects', 'c1.mode_of_completion'])
			.distinct()
			.where('spc1.study_plan_id', 'in', studyPlanIds)
			.where('c1.id', '=', eb =>
				eb
					.selectFrom(`${CourseTable._table} as c2`)
					.innerJoin(`${StudyPlanCourseTable._table} as spc2`, 'c2.id', 'spc2.course_id')
					.select(eb2 => eb2.fn.max('c2.id').as('id'))
					.where('spc2.study_plan_id', 'in', studyPlanIds)
					.whereRef('c2.ident', '=', 'c1.ident')
			)
			.execute()
		return rows.map(row => ({
			...row,
			mode_of_completion: (MODE_OF_COMPLETION_NORM[row.mode_of_completion ?? ''] ?? null) as CourseNameDTO['mode_of_completion']
		}))
	}

	/**
	 * @param {Partial<CoursesFilter>} requested - Active filter criteria.
	 * @returns {Promise<number>} COUNT DISTINCT on c1.id matching the filter.
	 */
	static async countFilteredCourses(db: Kysely<Database>, requested: Partial<CoursesFilter>): Promise<number> {
		const filters = await resolveFilters(db, requested)
		const query = CourseFilterBuilder.buildFilterQuery(db, filters).select(eb => eb.fn.count<number>('c1.id').distinct().as('total'))

		const result = await query.executeTakeFirst()
		return result?.total ?? 0
	}

	/**
	 * @param {Partial<CoursesFilter>} requested - Active filter criteria.
	 * @param {number} limit - Maximum number of IDs to return.
	 * @param {number} offset - Number of IDs to skip.
	 * @returns {Promise<number[]>} Ordered page of course IDs.
	 */
	static async fetchPaginatedCourseIds(db: Kysely<Database>, requested: Partial<CoursesFilter>, limit: number, offset: number): Promise<number[]> {
		const filters = await resolveFilters(db, requested)
		const isDefaultSort = !filters.sort_by

		let priorityFacultyId: string | null = null
		if (isDefaultSort && filters.study_plan_ids?.length) {
			// one extra query to derive faculty from study plans; avoids any API contract change
			const row = await db
				.selectFrom(`${StudyPlanTable._table} as sp`)
				.select('sp.faculty_id')
				.where('sp.id', 'in', filters.study_plan_ids)
				.where('sp.faculty_id', 'is not', null)
				.limit(1)
				.executeTakeFirst()
			priorityFacultyId = row?.faculty_id ?? null
		}

		let query = CourseFilterBuilder.buildFilterQuery(db, filters).select('c1.id').groupBy('c1.id')

		if (isDefaultSort && filters.found_ids) {
			query = query.orderBy(sql`MIN(found.position)`)
		} else if (priorityFacultyId) {
			query = query.orderBy(sql`CASE WHEN c1.faculty_id = ${priorityFacultyId} THEN 0 ELSE 1 END`).orderBy(sql.ref('c1.ident'), 'asc')
		} else if (filters.sort_by === 'studolog') {
			const score = sql`(SELECT sr.score FROM ${sql.table(StudologRatingTable._table)} AS sr WHERE sr.ident = c1.ident AND sr.checked_at >= CURRENT_TIMESTAMP - INTERVAL 7 DAY)`
			// Unrated courses come last in both directions.
			query = query
				.orderBy(sql`${score} IS NULL`)
				.orderBy(score, filters.sort_dir ?? 'desc')
				.orderBy(sql.ref('c1.ident'), 'asc')
		} else {
			query = query.orderBy(this.resolveSortColumn(filters.sort_by, 'c1'), filters.sort_dir ?? 'asc')
		}

		const results = await query.orderBy('c1.ident').orderBy('c1.id').limit(limit).offset(offset).execute()
		return results.map(r => r.id)
	}

	/**
	 * Fetches course rows for the given IDs, preserving the order of the input array
	 * via a MySQL FIELD() sort expression.
	 *
	 * @param {number[]} ids - Array of course IDs to fetch.
	 * @returns Courses in the same order as ids (FIELD() sort).
	 */
	static fetchCoursesByIds(db: Kysely<Database>, ids: number[]) {
		return db
			.selectFrom(`${CourseTable._table} as c1`)
			.selectAll('c1')
			.where('c1.id', 'in', ids)
			.orderBy(sql`FIELD(c1.id, ${sql.join(ids)})`)
			.execute()
	}

	/**
	 * @param {number[]} courseIds - Array of course IDs.
	 * @returns Faculty rows for all faculties referenced by the given courses.
	 */
	static fetchFacultiesByCourseIds(db: Kysely<Database>, courseIds: number[]) {
		return db
			.selectFrom(`${FacultyTable._table} as f1`)
			.selectAll('f1')
			.where(
				'f1.id',
				'in',
				db.selectFrom(`${CourseTable._table} as c1`).select('c1.faculty_id').where('c1.id', 'in', courseIds).where('c1.faculty_id', 'is not', null)
			)
			.execute()
	}

	/**
	 * @param {number[]} courseIds - Array of course IDs.
	 * @returns Course units with embedded slots array (jsonArrayFrom).
	 */
	static async fetchUnitsWithSlotsByCourseIds(db: Kysely<Database>, courseIds: number[]) {
		const units = await db
			.selectFrom(`${CourseUnitTable._table} as cu1`)
			.selectAll('cu1')
			.select(eb => [
				jsonArrayFrom(
					eb
						.selectFrom(`${CourseUnitSlotTable._table} as cus1`)
						.select([
							'cus1.id',
							'cus1.unit_id',
							'cus1.created_at',
							'cus1.updated_at',
							'cus1.type',
							'cus1.frequency',
							'cus1.date',
							'cus1.day',
							'cus1.time_from',
							'cus1.time_to',
							'cus1.location'
						])
						.whereRef('cus1.unit_id', '=', 'cu1.id')
				).as('slots')
			])
			.where('cu1.course_id', 'in', courseIds)
			.execute()

		return units.map(u => ({
			...u,
			has_exceptions: Boolean(u.has_exceptions),
			slots: (u.slots ?? []).map(slot => ({
				...slot,
				// Rows from before the job looked at the date are stored as weekly.
				frequency: slot.date ? ('single' as const) : slot.frequency,
				day: slot.day ? (INSIS_DAY_NORM[slot.day] ?? null) : null,
				type: getSlotType({ type: slot.type })
			}))
		}))
	}

	/**
	 * @param {number[]} courseIds - Array of course IDs.
	 * @returns Assessment rows for the given course IDs.
	 */
	static fetchAssessmentsByCourseIds(db: Kysely<Database>, courseIds: number[]) {
		return db.selectFrom(`${CourseAssessmentTable._table} as ca1`).selectAll('ca1').where('ca1.course_id', 'in', courseIds).execute()
	}

	/**
	 * @param {number[]} courseIds - Array of course IDs.
	 * @param {number[]} studyPlanIds - Array of study plan IDs to restrict the join.
	 * @returns study_plan_course rows linking the given courses to the given study plans, deduplicated to best row per course_id.
	 */
	static async fetchStudyPlanCoursesByCourseIds(db: Kysely<Database>, courseIds: number[], studyPlanIds: number[]) {
		// By code, like the period-scoped search: the plan may link the same course in another semester.
		const links = await db
			.selectFrom(`${CourseTable._table} as c1`)
			.innerJoin(`${StudyPlanCourseTable._table} as spc1`, 'spc1.course_ident', 'c1.ident')
			.selectAll('spc1')
			.select('c1.id as matched_course_id')
			.where('c1.id', 'in', courseIds)
			.where('spc1.study_plan_id', 'in', studyPlanIds)
			.execute()
		const rows = links.map(({ matched_course_id, ...link }) => ({ ...link, course_id: matched_course_id }))

		// Keep only the best-priority row per course_id so CourseInfo.vue shows one badge.
		const best = new Map<number, (typeof rows)[number]>()
		for (const row of rows) {
			const current = best.get(row.course_id)
			if (!current || priorityOf(row.group, row.category) < priorityOf(current.group, current.category)) {
				best.set(row.course_id, row)
			}
		}
		return [...best.values()]
	}

	private static normalizePipeField(raw: string | null, norm: Record<string, string>): string | null {
		if (!raw) return null
		return raw
			.split('|')
			.map(v => norm[v.trim()] ?? v.trim())
			.join('|')
	}

	private static normalizeModeOfDelivery(raw: string | null): string | null {
		if (!raw) return null
		const prefix = raw.split(';')[0]?.trim() ?? ''
		return MODE_OF_DELIVERY_NORM[prefix] ?? prefix
	}

	private static resolveSortColumn(sortBy?: string, tableAlias = 'c1'): ReturnType<typeof sql.ref> {
		const sortMap: Record<string, string> = {
			ident: `${tableAlias}.ident`,
			title: `${tableAlias}.title`,
			ects: `${tableAlias}.ects`,
			faculty: `${tableAlias}.faculty_id`,
			year: `${tableAlias}.year`,
			semester: `${tableAlias}.semester`
		}

		const col = sortMap[sortBy ?? 'ident'] ?? `${tableAlias}.ident`
		return sql.ref(col)
	}

	private static groupBy<T, K extends keyof T>(array: T[], key: K): Map<T[K], T[]> {
		return array.reduce((map, item) => {
			const keyValue = item[key]
			const existing = map.get(keyValue) ?? []
			existing.push(item)
			map.set(keyValue, existing)
			return map
		}, new Map<T[K], T[]>())
	}
}
