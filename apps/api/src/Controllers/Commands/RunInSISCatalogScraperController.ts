import { Request, Response } from 'express'
import * as z from 'zod'
import { Errors } from '@api/Errors'
import ScraperService from '@api/Services/ScraperService'
import { ScrapePeriodsSchema } from '@api/Validations'

// Strict, and refused when invalid: a misspelled option would otherwise start a full scrape.
const BodySchema = z.strictObject({
	faculties: z.array(z.string()).optional(),
	periods: ScrapePeriodsSchema.optional(),
	auto_queue_courses: z.boolean().optional()
})

/**
 * Manually triggers the scraper for the InSIS Course Catalog.
 *
 * This controller enqueues a job to crawl the InSIS catalog structure.
 * It is configured to automatically queue discovered courses for further processing.
 *
 * @route POST /commands/insis/catalog
 */
export default async function RunInSISCatalogScraperController(req: Request, res: Response) {
	const result = BodySchema.safeParse(req.body ?? {})

	if (!result.success) throw Errors.validation(result.error.issues)

	await ScraperService.enqueueCatalogScrape(result.data)

	return res.sendStatus(202)
}
