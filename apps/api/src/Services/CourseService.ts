import type { CourseNameDTO } from '@kreditozrouti/types'
import { CourseFacetService, CourseQueryService } from '@kreditozrouti/core/course-search'
import { mysql } from '@api/clients'
import { CoursesFilter } from '@api/Controllers/Courses/CoursesController'
import { CourseCacheService } from './Course/CourseCacheService'

/**
 * Course search for the web app and the partner API. The query logic lives in `@kreditozrouti/core/course-search`
 * (shared with the MCP server); this facade binds it to the API's MySQL client and adds the Redis facet cache,
 * which core cannot own because it must not import Redis.
 */
export default class CourseService {
	static getCoursesWithRelations(filters: Partial<CoursesFilter>, limit = 20, offset = 0) {
		return CourseQueryService.getCoursesWithRelations(mysql, filters, limit, offset)
	}

	static getCoursesByStudyPlan(studyPlanIds: number[]): Promise<CourseNameDTO[]> {
		return CourseQueryService.getCoursesByStudyPlan(mysql, studyPlanIds)
	}

	/** Facets for the given filters, read from the Redis cache on a hit and written on a miss (5 minutes). */
	static getCourseFacets(filters: CoursesFilter) {
		return CourseCacheService.facets(filters, () => CourseFacetService.computeAllFacets(mysql, filters))
	}
}
