import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type FailedHandler = (job: object | undefined, err: Error) => void

const { publish, listeners } = vi.hoisted(() => ({
	publish: vi.fn(() => Promise.resolve(1)),
	listeners: new Map<string, ((job: object | undefined, err: Error) => void)[]>()
}))

vi.mock('bullmq', () => ({
	Queue: vi.fn(),
	Worker: vi.fn(function (queue: string) {
		return { on: (event: string, listener: FailedHandler) => listeners.set(`${queue} ${event}`, [...(listeners.get(`${queue} ${event}`) ?? []), listener]) }
	})
}))
vi.mock('bullmq-otel', () => ({ BullMQOtel: vi.fn() }))
vi.mock('@api/clients', () => ({ queueRedis: { options: {}, publish }, mysql: {} }))
vi.mock('@api/Config/Config', () => ({ default: { isEnvProduction: () => false } }))
vi.mock('@api/Handlers/ScraperResponseHandler', () => ({ default: vi.fn() }))
vi.mock('@api/Jobs/RefreshStudologRatingsJob', () => ({ default: vi.fn() }))
vi.mock('@api/Services/Partner/MysqlUsageSink', () => ({}))
vi.mock('@api/Services/Partner/RedisUsageCounterStore', () => ({}))
vi.mock('@api/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@api/metrics', () => ({ collectQueueCounts: vi.fn(), instrumentWorker: vi.fn() }))

const fail = (job: object | undefined) => listeners.get('ScraperResponseQueue failed')?.forEach(listener => listener(job, new Error('connect ECONNREFUSED')))

beforeAll(() => import('../bullmq'))
beforeEach(() => vi.clearAllMocks())

describe('scrape results that could not be stored', () => {
	const job = { id: '1', name: 'InSIS Course Response', data: { type: 'InSIS:Course', course_id: 5 } }

	it('end the wait of the visitor when the last attempt failed', () => {
		fail({ ...job, finishedOn: 1 })
		expect(publish).toHaveBeenCalledExactlyOnceWith('course:updated:5', JSON.stringify({ status: 'failed', courseId: 5 }))
	})

	it('keep the visitor waiting while there are attempts left', () => {
		fail(job)
		fail(undefined)
		fail({ ...job, finishedOn: 1, data: { type: 'InSIS:StudyPlan' } })
		expect(publish).not.toHaveBeenCalled()
	})
})
