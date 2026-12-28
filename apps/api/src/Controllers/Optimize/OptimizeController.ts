import type { OptimizeRequest, OptimizeResponseDTO } from '@kreditozrouti/types'
import { MAX_EXPLORE_POOL_SIZE, MAX_POOL_SIZE } from '@kreditozrouti/core/domain'
import OptimizerService, { UnknownUnitsError } from '@kreditozrouti/core/services/OptimizerService'
import { Request, Response } from 'express'
import * as z from 'zod'
import { mysql } from '@api/clients'
import LoggerAPIContext from '@api/Context/LoggerAPIContext'
import { Errors } from '@api/Errors'
import { DaySchema, listOf, MAX_TIMETABLE_MEETINGS, TimeSelectionSchema } from '@api/Validations'

const SolverConstraintsSchema = z.object({
	credit_min: z.coerce.number().min(0).optional(),
	credit_max: z.coerce.number().min(0).optional(),
	blackout_windows: listOf(
		TimeSelectionSchema.refine(data => data.day != null, { message: 'blackout_windows require a day' }),
		100
	).optional(),
	preferred_days: listOf(DaySchema, 7).optional(),
	max_consecutive_minutes: z.coerce.number().min(0).optional()
})

// The solver uses only the first MAX_POOL_SIZE ids and reports `pool_truncated`, so a larger basket must reach it.
// This bound only keeps the request itself small.
const MAX_REQUEST_COURSE_IDS = MAX_POOL_SIZE * 10

const OptimizeRequestSchema = z.object({
	course_ids: listOf(z.coerce.number(), MAX_REQUEST_COURSE_IDS),
	constraints: SolverConstraintsSchema,
	mode: z.enum(['build', 'explore']).default('build'),
	locked_unit_ids: listOf(z.coerce.number(), MAX_TIMETABLE_MEETINGS).optional(),
	explore_course_ids: listOf(z.coerce.number(), MAX_EXPLORE_POOL_SIZE).optional()
}) satisfies z.ZodType<OptimizeRequest>

/** A page that was open before the last release still reads the title of a course from these. */
const withFormerNames = (response: OptimizeResponseDTO) => ({
	...response,
	removal_candidates: response.removal_candidates.map(candidate => ({
		...candidate,
		dropped_course_id: candidate.dropped_course.course_id,
		dropped_course_title: candidate.dropped_course.course_title
	}))
})

/**
 * Runs the timetable solver against a candidate course pool and returns
 * ranked, diversity-filtered timetable candidates.
 *
 * @param req - Express request object containing the OptimizeRequest payload.
 * @param res - Express response object.
 * @throws {ApiError} 403 - If validation of the request body fails.
 */
export default async function OptimizeController(req: Request, res: Response) {
	LoggerAPIContext.add({ body: req.body })

	const result = await OptimizeRequestSchema.safeParseAsync(req.body)

	if (!result.success) throw Errors.validation(result.error.issues)

	const response = await OptimizerService.optimize(mysql, result.data).catch((error: unknown) => {
		if (error instanceof UnknownUnitsError)
			throw Errors.validation([{ code: 'custom', path: ['locked_unit_ids'], message: error.message, input: result.data.locked_unit_ids }])
		throw error
	})

	LoggerAPIContext.add({
		candidate_count: response.full_candidates.length,
		partial: response.partial,
		mode: result.data.mode
	})

	return res.status(200).send(withFormerNames(response))
}
