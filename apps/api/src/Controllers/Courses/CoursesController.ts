import type { CoursesFilter } from '@kreditozrouti/types'
import { InSISStudyPlanCourseCategoryValues, InSISStudyPlanCourseGroupValues, KnownCampusValues } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import * as z from 'zod'
import LoggerAPIContext from '@api/Context/LoggerAPIContext'
import { Errors } from '@api/Errors'
import CourseService from '@api/Services/CourseService'
import StudologService from '@api/Services/StudologService'
import { listOf, MAX_IDS, MAX_TIMETABLE_MEETINGS, SemesterSchema, TextSchema, TimeSelectionSchema } from '@api/Validations'

const CoursesFilterSchema = z.object({
	detail: z.enum(['list', 'full']).optional(),
	facets: z.boolean().optional(),

	// Identity Filters
	ids: listOf(z.coerce.number(), MAX_IDS).optional(),
	idents: listOf(TextSchema, 50).optional(),
	title: z.string().max(200).optional(),
	search: z.string().max(200).optional(),

	// Academic Period Filters
	semesters: listOf(SemesterSchema, 20).optional(),
	years: listOf(z.coerce.number(), 50).optional(),

	// Organizational Filters
	faculty_ids: listOf(TextSchema, 50).optional(),
	levels: listOf(TextSchema, 10).optional(),
	languages: listOf(TextSchema, 20).optional(),

	// Time and place filters
	campuses: listOf(z.enum(KnownCampusValues), 10).optional(),
	include_times: listOf(TimeSelectionSchema, 50).optional(),
	exclude_times: listOf(TimeSelectionSchema, MAX_TIMETABLE_MEETINGS).optional(),

	// Personnel Filters
	lecturers: listOf(TextSchema, 30).optional(),

	// Study Plan Filters
	study_plan_ids: listOf(z.coerce.number(), 30).optional(),
	groups: listOf(z.enum(InSISStudyPlanCourseGroupValues), 20).optional(),
	categories: listOf(z.enum(InSISStudyPlanCourseCategoryValues), 20).optional(),

	// Course Properties Filters
	ects: listOf(z.coerce.number(), 50).optional(),
	mode_of_completions: listOf(TextSchema, 20).optional(),
	mode_of_deliveries: listOf(TextSchema, 100).optional(),
	assessment_methods: listOf(TextSchema, 10).optional(),

	// Student Rating Filters
	studolog_min_score: z.number().min(1).max(5).optional(),
	studolog_difficulties: listOf(z.string().max(64), 20).optional(),

	// Availability Filters
	completed_course_idents: listOf(z.coerce.string().max(32), 400).optional(),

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
