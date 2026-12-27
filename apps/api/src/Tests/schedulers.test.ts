import { expect, it, vi } from 'vitest'

vi.mock('bullmq', () => ({
	Queue: vi.fn(function (name: string) {
		return { getJobSchedulers: () => Promise.resolve([{ key: name }]) }
	}),
	Worker: vi.fn(function () {
		return { on: vi.fn() }
	})
}))
vi.mock('bullmq-otel', () => ({ BullMQOtel: vi.fn() }))
vi.mock('@api/clients', () => ({ mysql: {}, redis: {}, queueRedis: { options: {} } }))
vi.mock('@api/Handlers/ScraperResponseHandler', () => ({ default: vi.fn() }))
vi.mock('@api/Jobs/RefreshStudologRatingsJob', () => ({ default: vi.fn() }))
vi.mock('@api/Services/Partner/MysqlUsageSink', () => ({}))
vi.mock('@api/Services/Partner/RedisUsageCounterStore', () => ({}))
vi.mock('@api/Services/ResponseCacheService', () => ({ finishCacheFlushes: vi.fn() }))

it('lists the schedules of every queue, so a lost one can be noticed', async () => {
	const { scraper } = await import('../bullmq')
	const queues = (await scraper.listSchedulers()).map(({ key }) => key)
	expect(queues.sort()).toEqual(['ScraperRequestQueue', 'ScraperResponseQueue', 'partner-usage-flush', 'studolog-refresh'])
})
