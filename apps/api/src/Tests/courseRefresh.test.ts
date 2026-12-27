import { EventEmitter } from 'node:events'
import type { Request, Response } from 'express'
import type { CompiledQuery } from 'kysely'
import { DummyDriver, Kysely, MysqlAdapter, MysqlIntrospector, MysqlQueryCompiler } from 'kysely'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const jobs = vi.hoisted(() => [] as { url: string }[])
const lastScrapedAt = vi.hoisted(() => new Map<number, Date>())
const outage = vi.hoisted(() => ({ of: null as 'limits' | 'queue' | null }))

/** Answers a course lookup by id: every course below 100 000 exists, and was scraped when `lastScrapedAt` says so. */
class CourseDriver extends DummyDriver {
	override acquireConnection() {
		return Promise.resolve({
			executeQuery: (query: CompiledQuery) => {
				const id = Number(query.parameters[0])
				const rows =
					id < 100_000
						? [
								{
									id,
									url: `https://insis.vse.cz/katalog/syllabus.pl?predmet=${id}`,
									last_scraped_at: lastScrapedAt.get(id) ?? null,
									updated_at: new Date(0)
								}
							]
						: []
				return Promise.resolve({ rows } as never)
			},
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			streamQuery: async function* () {}
		})
	}
}

const mysql = new Kysely<never>({
	dialect: {
		createAdapter: () => new MysqlAdapter(),
		createDriver: () => new CourseDriver(),
		createIntrospector: kysely => new MysqlIntrospector(kysely),
		createQueryCompiler: () => new MysqlQueryCompiler()
	}
})

vi.mock('@api/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('@api/bullmq', () => ({
	scraper: {
		queue: {
			request: {
				add: (_name: string, data: { url: string }) =>
					outage.of === 'queue' ? Promise.reject(new Error('Connection is closed.')) : Promise.resolve({ id: String(jobs.push(data)) })
			}
		}
	}
}))
vi.mock('rate-limiter-flexible', async original => {
	const actual = await original<typeof import('rate-limiter-flexible')>()
	class Limiter extends actual.RateLimiterMemory {
		override consume(...args: Parameters<InstanceType<typeof actual.RateLimiterMemory>['consume']>) {
			// The budget of all visitors is asked last, so everything before it has already been counted.
			return outage.of === 'limits' && args[0] === 'all' ? Promise.reject(new Error('Command timed out')) : super.consume(...args)
		}
	}
	return { ...actual, RateLimiterRedis: Limiter }
})

const subscriber = Object.assign(new EventEmitter(), { psubscribe: () => Promise.resolve(), disconnect: vi.fn() })
/** Every cached answer is newer than the stored rows. */
const queueRedis = { get: () => Promise.resolve(String(Date.now())) }
vi.doMock('@api/clients', () => ({ mysql, redis: {}, queueRedis, createRedisSubscriber: () => subscriber }))

const MINUTE = 60_000

let press: (ip: string, courseId: number | string) => Promise<number>
let watch: (courseId: number) => Promise<string[]>

beforeEach(async () => {
	vi.useFakeTimers()
	jobs.length = 0
	lastScrapedAt.clear()
	outage.of = null

	// The limiters live as long as their modules, so every test starts with new ones.
	vi.resetModules()
	const { scraperRateLimit } = await import('../Middlewares/RateLimitMiddleware')
	const { CourseScraperController } = await import('../Controllers/Scraper/CourseScraperController')
	const limit = scraperRateLimit()

	press = async (ip, courseId) => {
		let answered = 0
		const res = { status: (code: number) => ((answered = code), res), json: () => res }
		const req = { ip, params: { id: String(courseId) } } as unknown as Request
		let passed = false
		await Promise.resolve(limit(req, res as unknown as Response, () => (passed = true))).catch((error: { status: number }) => {
			answered = error.status
		})
		if (passed) {
			await CourseScraperController.trigger(req, res as unknown as Response).catch((error: { status?: number }) => {
				answered = error.status ?? 500
			})
		}
		return answered
	}

	watch = async courseId => {
		const written: string[] = []
		const req = Object.assign(new EventEmitter(), { params: { id: String(courseId) } })
		const res = { setHeader: vi.fn(), flushHeaders: vi.fn(), write: (chunk: string) => written.push(chunk), end: vi.fn() }
		await CourseScraperController.status(req as unknown as Request, res as unknown as Response)
		await vi.advanceTimersByTimeAsync(5000)
		req.emit('close')
		return written.map(chunk => /^event: (\w+)/.exec(chunk)?.[1] ?? '')
	}
})
afterEach(() => vi.useRealTimers())

describe('course refresh by visitors', () => {
	it('queues one job per course and at most three per visitor', async () => {
		expect([await press('1.1.1.1', 1), await press('1.1.1.1', 2), await press('1.1.1.1', 3), await press('1.1.1.1', 4)]).toEqual([202, 202, 202, 429])
		expect(await press('2.2.2.2', 1)).toBe(429)
		expect(jobs).toHaveLength(3)
	})

	it('says how long a course that was just refreshed has to wait', async () => {
		await press('1.1.1.1', 1)
		await vi.advanceTimersByTimeAsync(MINUTE)
		const { CourseRefreshService } = await import('../Services/CourseRefreshService')
		await expect(CourseRefreshService.request(1)).rejects.toMatchObject({ status: 429, retryAfterSeconds: 540 })
	})

	it('leaves a course to the others when a visitor is over their own limit', async () => {
		for (let id = 1; id <= 10; id++) await press('1.1.1.1', id)
		expect(await press('2.2.2.2', 10)).toBe(202)
	})

	it('knows a course under every spelling of its number', async () => {
		expect(await press('1.1.1.1', '216')).toBe(202)
		for (const [i, spelling] of ['0216', '216.0', '0xd8', ' 216', '2.16e2'].entries()) expect(await press(`2.2.2.${i}`, spelling)).toBe(429)
		expect(jobs).toHaveLength(1)
	})

	it('counts one IPv6 network as one visitor, and mapped IPv4 addresses one by one', async () => {
		const answers = []
		for (let i = 1; i <= 4; i++) answers.push(await press(`2001:db8:0:1:${i}::${i}`, i))
		expect(answers).toEqual([202, 202, 202, 429])
		expect(await press('2001:db8:0:2::1', 4)).toBe(202)
		expect(await press('2001:db8::1:0:0:9', 5)).toBe(202)

		for (let i = 1; i <= 4; i++) expect(await press(`::ffff:10.0.0.${i}`, 10 + i)).toBe(202)
	})

	it('stays below a share of the InSIS limit, however many visitors there are', async () => {
		const pressMany = async (from: number, count: number) => {
			for (let i = from; i < from + count; i++) await press(`10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`, i + 1)
		}
		await pressMany(0, 400)
		// Two pages a course; InSIS gets at most 4 requests a second from us, 2,400 in ten minutes.
		expect(jobs.length * 2).toBeLessThanOrEqual(2400 / 4)
		expect(jobs.length).toBeGreaterThan(50)

		for (let round = 1; round < 6 * 24; round++) {
			await vi.advanceTimersByTimeAsync(10 * MINUTE - 1000)
			await pressMany(round * 400, 200)
		}
		// About one full catalog scrape a day.
		expect(jobs.length * 2).toBeLessThanOrEqual(8000)
	}, 60_000)

	it('does not use up the course when the shared budget is spent', async () => {
		let refused = 0
		for (let i = 1; !refused && i < 1000; i++) if ((await press(`10.0.${i >> 8}.${i & 255}`, i)) === 429) refused = i

		await vi.advanceTimersByTimeAsync(9 * MINUTE)
		expect(await press('9.9.9.9', refused)).toBe(429)
		await vi.advanceTimersByTimeAsync(1 * MINUTE)
		expect(await press('9.9.9.9', refused)).toBe(202)
	})

	it('answers a course scraped a few minutes ago from the stored row', async () => {
		lastScrapedAt.set(5, new Date(Date.now() - 4 * MINUTE))
		const events = watch(5)
		expect(await press('1.1.1.1', 5)).toBe(202)
		expect(await events).toEqual(['progress', 'complete'])
		expect(jobs).toHaveLength(0)

		// Nothing was spent on it, so once the row is older the same course can be refreshed.
		await vi.advanceTimersByTimeAsync(20 * MINUTE)
		expect(await press('1.1.1.1', 5)).toBe(202)
		expect(jobs).toHaveLength(1)
	})

	it('waits for the scrape when the stored row is older', async () => {
		lastScrapedAt.set(6, new Date(Date.now() - 60 * MINUTE))
		expect(await watch(6)).toEqual(['progress'])
	})

	it.each([
		['limits', 503],
		['queue', 500]
	] as const)('leaves the course free when the %s fail', async (part, status) => {
		outage.of = part
		expect(await press('1.1.1.1', 7)).toBe(status)
		expect(jobs).toHaveLength(0)

		outage.of = null
		expect(await press('2.2.2.2', 7)).toBe(202)
	})

	it('answers 404 for a course we do not have', async () => {
		expect(await press('1.1.1.1', 200_000)).toBe(404)
		expect(jobs).toHaveLength(0)
	})
})
