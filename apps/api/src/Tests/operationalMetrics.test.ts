import { EventEmitter } from 'node:events'
import type { Request, Response } from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@api/Config/Config', () => ({ default: { build: { version: 'test', commit: 'test' } } }))

const { collectCatalogAge, collectDataStores, collectQueueCounts, collectRedisMemory, instrumentWorker, metricsHandler } = await import('../metrics')

const never = () => new Promise<never>(() => undefined)

let mysql: () => Promise<unknown>
let redis: () => Promise<unknown>
let redisInfo: () => Promise<string>
let queueCounts: () => Promise<Record<string, number>>
let catalog: () => Promise<{ semester: string; year: number; medianScrapedAt: Date | null }[]>

// The registry is one per process, so the collectors are registered once and the answers change per test.
collectDataStores({ mysql: () => mysql(), redis: () => redis() })
collectRedisMemory(() => redisInfo())
collectQueueCounts([{ name: 'ScraperResponseQueue', getJobCounts: () => queueCounts() }])
collectCatalogAge(() => catalog())

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
	mysql = () => Promise.resolve()
	redis = () => Promise.resolve()
	redisInfo = () => Promise.resolve('# Memory\r\nused_memory:1048576\r\nused_memory_human:1.00M\r\nmaxmemory:268435456\r\n')
	queueCounts = () => Promise.resolve({ failed: 2 })
	catalog = () => Promise.resolve([])
})
afterEach(() => vi.useRealTimers())

/** The metrics page as Prometheus gets it, which gives up after 10 seconds. */
async function scrape(): Promise<string> {
	let body = ''
	const res = { set: () => res, send: (text: string) => (body = text) } as unknown as Response
	const handled = metricsHandler({ headers: {} } as Request, res)
	await vi.advanceTimersByTimeAsync(9000)
	await Promise.race([handled, new Promise(resolve => setImmediate(resolve))])
	return body
}

describe('metrics while a data store is away', () => {
	it('reports both stores as up when they answer', async () => {
		const page = await scrape()

		expect(page).toContain('data_store_up{store="mysql"} 1')
		expect(page).toContain('data_store_up{store="redis"} 1')
		expect(page).toContain('bullmq_job_count{queue="ScraperResponseQueue",state="failed"} 2')
	})

	it('still answers in time when Redis never does, and reports it as down', async () => {
		redis = redisInfo = queueCounts = never
		const page = await scrape()

		expect(page).toContain('data_store_up{store="mysql"} 1')
		expect(page).toContain('data_store_up{store="redis"} 0')
		expect(page).not.toContain('bullmq_job_count{')
		expect(page).not.toMatch(/^redis_memory_used_bytes/m)
	})

	it('reports a store that answers with an error as down', async () => {
		mysql = () => Promise.reject(new Error('Too many connections'))
		catalog = () => Promise.reject(new Error('Too many connections'))
		const page = await scrape()

		expect(page).toContain('data_store_up{store="mysql"} 0')
		expect(page).toContain('data_store_up{store="redis"} 1')
	})
})

describe('failed jobs', () => {
	it('count once, when there are no attempts left', async () => {
		const worker = Object.assign(new EventEmitter(), { name: 'q' })
		instrumentWorker(worker)
		const fail = (failed: object) => worker.emit('failed', failed)
		const job = { name: 'store', processedOn: 1000 }
		for (let attempt = 1; attempt < 5; attempt++) fail(job)
		expect(await scrape()).not.toContain('worker_jobs_total{queue="q"')

		fail({ ...job, finishedOn: 2000 })
		expect(await scrape()).toContain('worker_jobs_total{queue="q",job_name="store",outcome="failure"} 1')
	})
})

describe('Redis memory', () => {
	it('reads the use and the limit from the server', async () => {
		const page = await scrape()

		expect(page).toContain('redis_memory_used_bytes 1048576')
		expect(page).toContain('redis_memory_max_bytes 268435456')
	})
})

describe('age of the catalog', () => {
	it('reports nothing between registrations', async () => {
		expect(await scrape()).not.toContain('catalog_median_scrape_timestamp_seconds{')
	})

	it('reports the open periods, and zero for one without courses', async () => {
		catalog = () =>
			Promise.resolve([
				{ semester: 'LS', year: 2026, medianScrapedAt: new Date('2027-01-05T02:30:00Z') },
				{ semester: 'ZS', year: 2027, medianScrapedAt: null }
			])
		const page = await scrape()

		expect(page).toContain(`catalog_median_scrape_timestamp_seconds{semester="LS",year="2026"} ${Date.parse('2027-01-05T02:30:00Z') / 1000}`)
		expect(page).toContain('catalog_median_scrape_timestamp_seconds{semester="ZS",year="2027"} 0')
	})

	it('forgets a period when its window closes', async () => {
		catalog = () => Promise.resolve([{ semester: 'LS', year: 2026, medianScrapedAt: new Date() }])
		await scrape()
		catalog = () => Promise.resolve([])

		expect(await scrape()).not.toContain('catalog_median_scrape_timestamp_seconds{')
	})
})
