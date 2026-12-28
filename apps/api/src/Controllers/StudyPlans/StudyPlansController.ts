import type { StudyPlansFilter } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import * as z from 'zod'
import LoggerAPIContext from '@api/Context/LoggerAPIContext'
import { Errors } from '@api/Errors'
import InSISService from '@api/Services/InSISService'
import StudyPlanService from '@api/Services/StudyPlanService'
import { listOf, MAX_IDS, SemesterSchema, TextSchema } from '@api/Validations'

const StudyPlansFilterSchema = z.object({
	// Identity Filters
	ids: listOf(z.coerce.number(), MAX_IDS).optional(),
	idents: listOf(TextSchema, 100).optional(),
	title: z.string().max(200).optional(),

	// Academic Period Filters
	semesters: listOf(SemesterSchema, 20).optional(),
	years: listOf(z.coerce.number(), 50).optional(),

	// Organizational Filters
	faculty_ids: listOf(TextSchema, 50).optional(),
	levels: listOf(TextSchema, 20).optional(),
	mode_of_studies: listOf(TextSchema, 20).optional(),
	study_lengths: listOf(TextSchema, 50).optional(),

	// Course Filters (filter plans by courses they contain)
	has_course_ids: listOf(z.coerce.number(), MAX_IDS).optional(),
	has_course_idents: listOf(TextSchema, MAX_IDS).optional(),

	// Sorting
	sort_by: z.enum(['ident', 'title', 'faculty_id', 'year', 'semester', 'level']).optional().default('ident'),
	sort_dir: z.enum(['asc', 'desc']).optional().default('asc'),

	// Pagination
	limit: z.coerce.number().min(0).max(100).optional().default(20),
	offset: z.coerce.number().min(0).optional().default(0)
}) satisfies z.ZodType<StudyPlansFilter>

export type { StudyPlansFilter } from '@kreditozrouti/types'

/**
 * Retrieves a paginated list of study plans with full relations based on filtering criteria.
 *
 * Returns study plans with:
 * - Faculty information
 * - Course associations (IDs, idents, groups, categories)
 *
 * @param req - Express request object containing the filter payload.
 * @param res - Express response object.
 * @throws {ApiError} 403 - If the validation of the search request fails.
 */
export default async function StudyPlansController(req: Request, res: Response) {
	LoggerAPIContext.add({ body: req.body })

	// 1. Validation
	const result = await StudyPlansFilterSchema.safeParseAsync(req.body)

	if (!result.success) throw Errors.validation(result.error.issues)

	const filter = result.data

	filter.years ??= InSISService.getPeriodsForLastYears(4).map(p => p.year)

	// 2. Service Call (Parallel Execution)
	const [{ plans, total }, facets] = await Promise.all([
		StudyPlanService.getStudyPlansWithRelations(filter, filter.limit, filter.offset),
		StudyPlanService.getStudyPlanFacets(filter)
	])

	LoggerAPIContext.add({
		plans_count: plans.length,
		total_count: total,
		facets_count: Object.keys(facets).length
	})

	// 3. Response Assembly
	const response = {
		data: plans,
		facets,
		meta: {
			limit: filter.limit ?? 20,
			offset: filter.offset ?? 0,
			count: plans.length,
			total
		}
	}

	return res.status(200).send(response)
}
