import { describe, expect, it, vi } from 'vitest'

interface Added {
	data: { url: string }
	opts: { priority?: number; deduplication: { id: string; ttl?: number } }
}

const addBulk = vi.hoisted(() => vi.fn<(jobs: Added[]) => Promise<void>>(() => Promise.resolve()))
vi.mock('@scraper/bullmq', () => ({ default: { queue: { request: { addBulk } } } }))

const { QueueService } = await import('../Services/QueueService')

describe('courses queued by a catalog scrape', () => {
	it('are recognised as long as they wait, however long that is, and wait behind visitors', async () => {
		await QueueService.queueCourseRequests([{ url: 'https://insis.vse.cz/katalog/syllabus.pl?predmet=5', courseId: 5 }])

		const [job] = addBulk.mock.calls[0][0]
		// With a `ttl` BullMQ forgets the job after that time, even if it is still waiting.
		expect(job.opts.deduplication).toEqual({ id: 'InSIS:Course:5' })
		expect(job.opts.priority).toBeGreaterThan(0)
	})
})
