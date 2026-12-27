import { beforeEach, describe, expect, it, vi } from 'vitest'

interface Added {
	name: string
	data: object
	opts: { priority?: number }
}

const added = vi.hoisted(() => [] as Added[])
const failed = vi.hoisted(() => ({ request: [] as object[], response: [] as object[] }))

vi.mock('@api/clients', () => ({ mysql: {} }))
vi.mock('@api/bullmq', () => ({
	scraper: {
		queue: {
			request: {
				getJobs: () => Promise.resolve(failed.request),
				add: (name: string, data: object, opts: Added['opts']) => Promise.resolve(void added.push({ name, data, opts }))
			},
			response: { getJobs: () => Promise.resolve(failed.response) }
		}
	}
}))

const { default: ScraperService } = await import('../Services/ScraperService')

beforeEach(() => {
	added.length = 0
	failed.request = []
	failed.response = []
})

describe('retryFailedScrapes', () => {
	it('puts thousands of failed pages behind the visitors', async () => {
		const job = (data: object) => ({ data, remove: () => Promise.resolve() })
		failed.request = [job({ type: 'InSIS:Course', url: 'a' }), job({ type: 'InSIS:StudyPlan', url: 'b' }), job({ type: 'InSIS:Catalog' })]

		expect(await ScraperService.retryFailedScrapes(['InSIS:Course', 'InSIS:StudyPlan'])).toEqual({ 'InSIS:Course': 1, 'InSIS:StudyPlan': 1 })
		// BullMQ takes jobs without a priority first.
		expect(added.map(({ opts }) => opts.priority)).toEqual([10, 10])
	})

	it('gives a result that could not be stored all its attempts again', async () => {
		const retry = vi.fn(() => Promise.resolve())
		failed.response = [{ data: { type: 'InSIS:Course' }, retry }]

		await ScraperService.retryFailedScrapes(['InSIS:Course'])
		expect(retry).toHaveBeenCalledExactlyOnceWith('failed', { resetAttemptsMade: true })
	})
})
