import type { OptimizeRequest } from '@kreditozrouti/types'
import { MAX_EXPLORE_POOL_SIZE, MAX_POOL_SIZE } from '@kreditozrouti/core/domain'
import OptimizerService from '@kreditozrouti/core/services/OptimizerService'
import { Request, Response } from 'express'
import * as z from 'zod'
import { mysql } from '@api/clients'
import LoggerAPIContext from '@api/Context/LoggerAPIContext'
import { Errors } from '@api/Errors'
import { DaySchema, TimeSelectionSchema } from '@api/Validations'

const SolverConstraintsSchema = z.object({
	required_course_ids: z.array(z.coerce.number()).optional(),
	excluded_course_ids: z.array(z.coerce.number()).optional(),
	credit_min: z.coerce.number().min(0).optional(),
	credit_max: z.coerce.number().min(0).optional(),
	blackout_windows: z.array(TimeSelectionSchema.refine(data => data.day != null, { message: 'blackout_windows require a day' })).optional(),
	preferred_days: z.array(DaySchema).optional(),
	max_consecutive_minutes: z.coerce.number().min(0).optional()
})

// The solver uses only the first MAX_POOL_SIZE ids and reports `pool_truncated`, so a larger basket must reach it.
// This bound only keeps the request itself small.
const MAX_REQUEST_COURSE_IDS = MAX_POOL_SIZE * 10

const OptimizeRequestSchema = z.object({
	course_ids: z.array(z.coerce.number()).min(0).max(MAX_REQUEST_COURSE_IDS),
	constraints: SolverConstraintsSchema,
	mode: z.enum(['build', 'explore']).default('build'),
	locked_unit_ids: z.array(z.coerce.number()).optional(),
	explore_course_ids: z.array(z.coerce.number()).max(MAX_EXPLORE_POOL_SIZE).optional()
}) satisfies z.ZodType<OptimizeRequest>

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

	// The solver lives in core (shared with MCP) and throws plain errors; keep the API's 500 shape.
	const response = await OptimizerService.optimize(mysql, result.data).catch((error: unknown) => {
		throw Errors.internal(error instanceof Error ? error.message : 'Failed to optimize timetable')
	})

	LoggerAPIContext.add({
		candidate_count: response.full_candidates.length,
		partial: response.partial,
		mode: result.data.mode
	})

	return res.status(200).send(response)
}
