import { Request, Response } from 'express'
import * as z from 'zod'
import { Errors } from '@api/Errors'
import ScraperService from '@api/Services/ScraperService'
import { ScrapePeriodsSchema } from '@api/Validations'

// Strict, and refused when invalid: a misspelled option would otherwise start a full scrape.
const BodySchema = z.strictObject({
	faculties: z.array(z.string()).optional(),
	periods: ScrapePeriodsSchema.optional()
})

/**
 * Manually triggers the scraper for InSIS Study Plans.
 *
 * This controller enqueues a job to scrape study plans. It is configured
 * to automatically queue both child study plans and associated courses.
 *
 * @route POST /commands/insis/studyplans
 */
export default async function RunInSISStudyPlansScraperController(req: Request, res: Response) {
	const result = BodySchema.safeParse(req.body ?? {})

	if (!result.success) throw Errors.validation(result.error.issues)

	await ScraperService.enqueueStudyPlansScrape(result.data)

	return res.sendStatus(202)
}
