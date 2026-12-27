import type { CoursesFilter } from '@kreditozrouti/types'
import { InSISStudyPlanCourseCategoryValues, InSISStudyPlanCourseGroupValues, KnownCampusValues } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import * as z from 'zod'
import LoggerAPIContext from '@api/Context/LoggerAPIContext'
import { Errors } from '@api/Errors'
import CourseService from '@api/Services/CourseService'
import StudologService from '@api/Services/StudologService'
import { MAX_TIMETABLE_MEETINGS, SemesterSchema, TimeSelectionSchema } from '@api/Validations'

const CoursesFilterSchema = z.object({
	detail: z.enum(['list', 'full']).optional(),
	facets: z.boolean().optional(),

	// Identity Filters
	ids: z.array(z.coerce.number()).optional(),
	idents: z.array(z.string()).max(1000).optional(),
	title: z.string().max(200).optional(),
	search: z.string().max(200).optional(),

	// Academic Period Filters
	semesters: z.array(SemesterSchema).optional(),
	years: z.array(z.coerce.number()).optional(),

	// Organizational Filters
	faculty_ids: z.array(z.string()).optional(),
	levels: z.array(z.string()).optional(),
	languages: z.array(z.string()).optional(),

	// Time and place filters
	campuses: z.array(z.enum(KnownCampusValues)).optional(),
	include_times: z.array(TimeSelectionSchema).max(MAX_TIMETABLE_MEETINGS).optional(),
	exclude_times: z.array(TimeSelectionSchema).max(MAX_TIMETABLE_MEETINGS).optional(),

	// Personnel Filters
	lecturers: z.array(z.string()).optional(),

	// Study Plan Filters
	study_plan_ids: z.array(z.coerce.number()).optional(),
	groups: z.array(z.enum(InSISStudyPlanCourseGroupValues)).optional(),
	categories: z.array(z.enum(InSISStudyPlanCourseCategoryValues)).optional(),

	// Course Properties Filters
	ects: z.array(z.coerce.number()).optional(),
	mode_of_completions: z.array(z.string()).optional(),
	mode_of_deliveries: z.array(z.string()).optional(),
	assessment_methods: z.array(z.string()).optional(),

	// Student Rating Filters
	studolog_min_score: z.number().min(1).max(5).optional(),
	studolog_difficulties: z.array(z.string().max(64)).max(20).optional(),

	// Availability Filters
	completed_course_idents: z.array(z.coerce.string()).optional(),

	// Sorting
	sort_by: z.enum(['ident', 'title', 'ects', 'faculty', 'year', 'semester', 'studolog']).optional(),
	sort_dir: z.enum(['asc', 'desc']).optional(),

	// Pagination
	limit: z.coerce.number().min(0).max(100).optional().default(20),
	offset: z.coerce.number().min(0).optional().default(0)
}) satisfies z.ZodType<CoursesFilter>

export type { CoursesFilter } from '@kreditozrouti/types'

/**
 * Retrieves a paginated list of courses with full relations based on complex filtering criteria.
 *
 * Returns courses with:
 * - Faculty information
 * - Timetable units and slots
 * - Assessment methods
 * - Study plan associations (when filtering by study_plan_id)
 * - Studolog rating, unless it was not looked up yet
 *
 * @param req - Express request object containing the filter payload.
 * @param res - Express response object.
 * @throws {ApiError} 403 - If the validation of the search request fails.
 */
export default async function CoursesController(req: Request, res: Response) {
	LoggerAPIContext.add({ body: req.body })

	// 1. Validation
	const result = await CoursesFilterSchema.safeParseAsync(req.body)

	if (!result.success) throw Errors.validation(result.error.issues)

	const filter = result.data

	// 2. Service Call (Parallel Execution)
	const [{ courses, total }, facets] = await Promise.all([
		CourseService.getCoursesWithRelations(filter, filter.limit, filter.offset),
		filter.facets === false ? {} : CourseService.getCourseFacets(filter)
	])

	const ratings = await StudologService.getKnownStats(courses.map(course => course.ident))

	LoggerAPIContext.add({
		courses_count: courses.length,
		total_count: total,
		facets_count: Object.keys(facets).length
	})

	// 3. Response Assembly
	const response = {
		data: courses.map(course => ({ ...course, studolog: ratings.get(course.ident) })),
		facets,
		meta: {
			limit: filter.limit ?? 20,
			offset: filter.offset ?? 0,
			count: courses.length,
			total
		}
	}

	return res.status(200).send(response)
}
