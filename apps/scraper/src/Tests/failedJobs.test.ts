import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type FailedHandler = (job: object | undefined, err: Error) => void

const { publish, logError, on } = vi.hoisted(() => ({ publish: vi.fn(() => Promise.resolve(1)), logError: vi.fn(), on: vi.fn() }))

vi.mock('bullmq', () => ({
	Queue: vi.fn(),
	Worker: vi.fn(function () {
		return { on }
	})
}))
vi.mock('bullmq-otel', () => ({ BullMQOtel: vi.fn() }))
vi.mock('@scraper/clients', () => ({ redis: { options: {}, publish } }))
vi.mock('@scraper/Handlers/ScraperRequestHandler', () => ({ default: vi.fn() }))
vi.mock('@scraper/logger', () => ({ logger: { error: logError, warn: vi.fn(), info: vi.fn() } }))
vi.mock('@scraper/metrics', () => ({ instrumentWorker: vi.fn() }))

let onFailed: FailedHandler

beforeAll(async () => {
	const { default: scraper } = await import('@scraper/bullmq')
	scraper.init()
	onFailed = on.mock.calls.find(([event]) => event === 'failed')![1] as FailedHandler
})
beforeEach(() => {
	vi.clearAllMocks()
})

const job = {
	id: '1',
	name: 'course',
	opts: { attempts: 3 },
	attemptsMade: 1,
	data: { type: 'InSIS:Course', url: 'https://insis.vse.cz/katalog/syllabus.pl?predmet=226055' }
}

describe('failed scrape jobs', () => {
	it('tell the waiting visitor when a job stalled too often, although it has attempts left', () => {
		onFailed({ ...job, finishedOn: 1 }, new Error('job stalled more than allowable limit'))
		expect(logError).toHaveBeenCalledOnce()
		expect(publish).toHaveBeenCalledExactlyOnceWith('course:updated:226055', JSON.stringify({ status: 'failed', courseId: 226055 }))
	})

	it('stay quiet while BullMQ is going to retry', () => {
		onFailed(job, new Error('timeout'))
		expect(logError).not.toHaveBeenCalled()
		expect(publish).not.toHaveBeenCalled()
	})
})
