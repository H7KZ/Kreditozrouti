import type { FacetItem } from '@kreditozrouti/types'
import { StudyPlansFilter } from '@api/Controllers/StudyPlans/StudyPlansController'
import { StudyPlanCacheService } from './StudyPlanCacheService'
import { FacetColumn, StudyPlanFilterBuilder } from './StudyPlanFilterBuilder'

export class StudyPlanFacetService {
	/**
	 * Returns the facet object for the given filters, reading from Redis cache on hit
	 * and writing on miss. Facets are computed cross-filtered (each facet dimension
	 * excludes its own filter when computing counts).
	 *
	 * @param {StudyPlansFilter} filters - The full filter object for the current request.
	 * @returns Facet object (see StudyPlansResponse['facets']). Reads from Redis cache; writes on miss.
	 */
	public static getStudyPlanFacets(filters: StudyPlansFilter) {
		return StudyPlanCacheService.facets(filters, () => this.computeAllFacetsInParallel(filters))
	}

	/**
	 * Fires all six facet dimension queries concurrently and returns the combined result.
	 *
	 * @param {StudyPlansFilter} filters - The full filter object for the current request.
	 * @returns All six facet dimensions (faculties, levels, modes_of_studies, semesters, years,
	 *   study_lengths) computed in parallel.
	 */
	public static async computeAllFacetsInParallel(filters: StudyPlansFilter) {
		const [faculties, levels, modesOfStudies, semesters, years, studyLengths] = await Promise.all([
			this.getSimpleFacet(filters, 'faculty_id'),
			this.getSimpleFacet(filters, 'level'),
			this.getSimpleFacet(filters, 'mode_of_study'),
			this.getSimpleFacet(filters, 'semester'),
			this.getSimpleFacet(filters, 'year'),
			this.getSimpleFacet(filters, 'study_length')
		])

		return {
			faculties,
			levels,
			modes_of_studies: modesOfStudies,
			semesters,
			years,
			study_lengths: studyLengths
		}
	}

	/**
	 * Computes a single facet dimension for a given StudyPlan column, leaving out the filter of that column.
	 *
	 * @param {StudyPlansFilter} filters - The full filter object for the current request.
	 * @param {FacetColumn} column - The StudyPlan table column to facet on.
	 * @returns {Promise<FacetItem[]>} Array of `{ value, count }` FacetItem entries sorted by count desc.
	 */
	public static async getSimpleFacet(filters: StudyPlansFilter, column: FacetColumn): Promise<FacetItem[]> {
		return StudyPlanFilterBuilder.buildFilterQuery(filters, column)
			.select(`sp.${column} as value`)
			.select(eb => eb.fn.count<number>('sp.id').distinct().as('count'))
			.where(`sp.${column}`, 'is not', null)
			.groupBy(`sp.${column}`)
			.orderBy('count', 'desc')
			.execute()
	}
}
