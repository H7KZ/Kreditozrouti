import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const service = {
	enqueueCatalogScrape: vi.fn(() => Promise.resolve()),
	enqueueStudyPlansScrape: vi.fn(() => Promise.resolve()),
	enqueueCourseScrape: vi.fn(() => Promise.resolve())
}

vi.mock('@api/Services/ScraperService', () => ({ default: service }))

const { default: catalog } = await import('../Controllers/Commands/RunInSISCatalogScraperController')
const { default: studyPlans } = await import('../Controllers/Commands/RunInSISStudyPlansScraperController')
const { default: course } = await import('../Controllers/Commands/RunInSISCourseScraperController')

const run = (controller: (req: Request, res: Response) => Promise<unknown>, body: unknown) =>
	controller({ body } as Request, { sendStatus: vi.fn() } as unknown as Response)

describe('operator scrape commands', () => {
	beforeEach(() => vi.clearAllMocks())

	it('passes the requested periods on', async () => {
		const body = { auto_queue_courses: true, periods: [{ semester: 'LS', year: 2026 }] }
		await run(catalog, body)

		expect(service.enqueueCatalogScrape).toHaveBeenCalledWith(body)
	})

	it('scrapes the defaults when no body is sent', async () => {
		await run(studyPlans, undefined)

		expect(service.enqueueStudyPlansScrape).toHaveBeenCalledWith({})
	})

	it.each([{ periods: [{ semester: 'XX', year: 2026 }] }, { period: [{ semester: 'LS', year: 2026 }] }])(
		'refuses an invalid body instead of scraping everything: %j',
		async body => {
			await expect(run(catalog, body)).rejects.toMatchObject({ type: 'VALIDATION' })
			expect(service.enqueueCatalogScrape).not.toHaveBeenCalled()
		}
	)

	it('takes only InSIS addresses', async () => {
		await run(course, { url: 'https://insis.vse.cz/katalog/syllabus.pl?predmet=1' })
		expect(service.enqueueCourseScrape).toHaveBeenCalledOnce()

		for (const url of ['https://example.com/', 'http://insis.vse.cz/', 'https://insis.vse.cz.example.com/', 'katalog']) {
			await expect(run(course, { url })).rejects.toMatchObject({ type: 'VALIDATION' })
		}
		expect(service.enqueueCourseScrape).toHaveBeenCalledOnce()
	})
})
