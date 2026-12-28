import type { StudyPlanCoursesFilter } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import * as z from 'zod'
import LoggerAPIContext from '@api/Context/LoggerAPIContext'
import { Errors } from '@api/Errors'
import CourseService from '@api/Services/CourseService'
import { listOf } from '@api/Validations'

const StudyPlanCoursesFilterSchema = z.object({
	study_plan_ids: listOf(z.coerce.number(), 30)
}) satisfies z.ZodType<StudyPlanCoursesFilter>

export type { StudyPlanCoursesFilter } from '@kreditozrouti/types'

/**
 * Retrieves the names of the courses of the given study plans, for marking what a student has completed.
 *
 * @param req - Express request object containing the filter payload.
 * @param res - Express response object.
 * @throws {ApiError} 403 - If the validation of the search request fails.
 */
export default async function StudyPlanCoursesController(req: Request, res: Response) {
	LoggerAPIContext.add({ body: req.body })

	// 1. Validation
	const result = await StudyPlanCoursesFilterSchema.safeParseAsync(req.body)

	if (!result.success) throw Errors.validation(result.error.issues)

	const studyPlanIds = result.data.study_plan_ids

	// 2. Service Call
	const courses = await CourseService.getCoursesByStudyPlan(studyPlanIds)

	LoggerAPIContext.add({
		courses_count: courses.length
	})

	// 3. Response Assembly
	const response = {
		data: courses,
		meta: {
			count: courses.length,
			total: courses.length
		}
	}

	return res.status(200).send(response)
}
