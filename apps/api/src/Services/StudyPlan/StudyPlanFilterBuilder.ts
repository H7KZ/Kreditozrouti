import { Nullable, SelectQueryBuilder } from 'kysely'
import { mysql } from '@api/clients'
import { StudyPlansFilter } from '@api/Controllers/StudyPlans/StudyPlansController'
import { Database, ExcludeMethods, StudyPlan, StudyPlanCourseTable, StudyPlanTable } from '@api/Database/types'

/** Column of a plan that can be counted by value. */
export type FacetColumn = keyof ExcludeMethods<StudyPlan>

type QueryBuilder = SelectQueryBuilder<
	Database & { sp: StudyPlanTable } & {
		spc: Nullable<StudyPlanCourseTable>
	},
	'sp' | 'spc',
	object
>

export class StudyPlanFilterBuilder {
	/**
	 * Builds the base Kysely query for study plans, conditionally joining study_plan_courses
	 * when the active filters require it, then applies all filter conditions.
	 *
	 * @param {Partial<StudyPlansFilter>} filters - Active filter criteria.
	 * @param {FacetColumn} [ignoreFacet] - Column whose own filter is left out (used for cross-filtering).
	 * @returns {QueryBuilder} Kysely SelectQueryBuilder with filters and optional left join applied.
	 */
	public static buildFilterQuery(filters: Partial<StudyPlansFilter>, ignoreFacet?: FacetColumn): QueryBuilder {
		const needsJoin = this.needsCoursesJoin(filters)

		let query: QueryBuilder = mysql.selectFrom(`${StudyPlanTable._table} as sp`)

		if (needsJoin) {
			query = query.leftJoin(`${StudyPlanCourseTable._table} as spc`, 'sp.id', 'spc.study_plan_id')
		}

		return this.applyFilters(query, filters, ignoreFacet)
	}

	/**
	 * Returns true when the active filters require a left join on study_plan_courses.
	 *
	 * @param {Partial<StudyPlansFilter>} filters - Active filter criteria.
	 * @returns {boolean} True when has_course_ids or has_course_idents is present.
	 */
	public static needsCoursesJoin(filters: Partial<StudyPlansFilter>): boolean {
		return !!filters.has_course_ids?.length || !!filters.has_course_idents?.length
	}

	/**
	 * Applies all active filter conditions to the provided query, skipping the dimension
	 * of the column ignoreFacet (used for cross-filtering facet counts).
	 *
	 * @param {QueryBuilder} query - Base Kysely query to extend.
	 * @param {Partial<StudyPlansFilter>} filters - Active filter criteria.
	 * @param {FacetColumn} [ignoreFacet] - Column whose own filter is left out.
	 * @returns {QueryBuilder} Query with all applicable where clauses applied.
	 */
	public static applyFilters(query: QueryBuilder, filters: Partial<StudyPlansFilter>, ignoreFacet?: FacetColumn): QueryBuilder {
		// Identity filters
		if (filters.ids?.length && ignoreFacet !== 'id') {
			query = query.where('sp.id', 'in', filters.ids)
		}

		if (filters.idents?.length && ignoreFacet !== 'ident') {
			query = query.where(eb => eb.or(filters.idents!.map((v: string) => eb('sp.ident', 'like', `%${v}%`))))
		}

		if (filters.title && ignoreFacet !== 'title') {
			query = query.where('sp.title', 'like', `%${filters.title}%`)
		}

		// Faculty & Period
		if (filters.faculty_ids?.length && ignoreFacet !== 'faculty_id') {
			query = query.where('sp.faculty_id', 'in', filters.faculty_ids)
		}

		if (filters.years?.length && ignoreFacet !== 'year') {
			query = query.where('sp.year', 'in', filters.years)
		}

		if (filters.semesters?.length && ignoreFacet !== 'semester') {
			query = query.where('sp.semester', 'in', filters.semesters)
		}

		if (filters.levels?.length && ignoreFacet !== 'level') {
			query = query.where('sp.level', 'in', filters.levels)
		}

		if (filters.mode_of_studies?.length && ignoreFacet !== 'mode_of_study') {
			query = query.where('sp.mode_of_study', 'in', filters.mode_of_studies)
		}

		if (filters.study_lengths?.length && ignoreFacet !== 'study_length') {
			query = query.where('sp.study_length', 'in', filters.study_lengths)
		}

		// Course-related filters
		if (filters.has_course_ids?.length) {
			query = query.where('spc.course_id', 'in', filters.has_course_ids)
		}

		if (filters.has_course_idents?.length) {
			query = query.where('spc.course_ident', 'in', filters.has_course_idents)
		}

		return query
	}
}
