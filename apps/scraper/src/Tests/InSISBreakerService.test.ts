import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeRedis } from './fakeRedis'

const redis = vi.hoisted(() => ({ current: null as unknown as FakeRedis }))

vi.mock('@scraper/clients', async () => {
	const { FakeRedis } = await import('./fakeRedis')
	redis.current = new FakeRedis()
	return { redis: redis.current }
})
vi.mock('@scraper/Config/Config', () => ({ default: { build: {} } }))
vi.mock('@scraper/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const { InSISBreakerService: breaker } = await import('../Services/InSISBreakerService')
const { logger } = await import('@scraper/logger')
const { observeInSISBreaker, startMetricsServer } = await import('../metrics')

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)
const pausedMinutes = async () => (await breaker.pausedFor()) / MINUTE

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] })
	redis.current.clear()
})
afterEach(() => vi.useRealTimers())

/** Ends the pause and takes the test, like the first request after it. */
async function takeTest() {
	wait(await breaker.pausedFor())
	expect(await breaker.admit()).toEqual({ waitMs: 0, isTest: true })
}

describe('InSIS breaker', () => {
	it('pauses longer each time the test fails, at most six hours', async () => {
		await breaker.refused('page')
		const pauses = [await pausedMinutes()]
		for (let i = 0; i < 6; i++) {
			await takeTest()
			await breaker.testFailed('refused')
			pauses.push(await pausedMinutes())
		}
		expect(pauses).toEqual([1, 4, 16, 64, 256, 360, 360])
	})

	it('counts several refusals of one moment once', async () => {
		await Promise.all([breaker.refused('a'), breaker.refused('b'), breaker.unusable('c'), breaker.refused('d')])
		expect(await pausedMinutes()).toBe(1)
	})

	it('asks for no test because of one page, however often it fails', async () => {
		for (let i = 0; i < 10; i++) expect(await breaker.unusable('broken')).toBe(false)
	})

	it('asks for one test, but does not pause, after five different unusable pages in a row', async () => {
		for (let i = 0; i < 20; i++) {
			expect(await breaker.unusable(`page ${i}`)).toBe(false)
			if (i % 4 === 3) await breaker.usable()
		}

		const answers = await Promise.all(Array.from({ length: 10 }, (_, i) => breaker.unusable(`page ${i}`)))
		expect(answers.filter(Boolean)).toHaveLength(1)
		expect(await breaker.pausedFor()).toBe(0)
	})

	it('pauses when that test fails, and forgets the pages when it passes', async () => {
		for (let i = 0; i < 5; i++) await breaker.unusable(`page ${i}`)
		await breaker.testPassed()
		wait(HOUR)
		expect(await breaker.unusable('page 5')).toBe(false)

		for (let i = 0; i < 5; i++) await breaker.unusable(`page ${i}`)
		expect(await breaker.testFailed('unusable')).toBe(60)
		expect(await pausedMinutes()).toBe(1)
	})

	it('does not test again right after a good answer', async () => {
		const fivePages = async () => {
			let asked = false
			for (let i = 0; i < 5; i++) asked = (await breaker.unusable(`page ${i}`)) || asked
			return asked
		}
		expect(await fivePages()).toBe(true)
		await breaker.testPassed()
		expect(await fivePages()).toBe(false)
		wait(MINUTE)
		expect(await fivePages()).toBe(true)
	})

	it('pauses for a minute an hour at most, however many pages are refused, as long as the tests pass', async () => {
		await breaker.refused('first')
		expect(await pausedMinutes()).toBe(1)
		await takeTest()
		await breaker.testPassed()

		for (let i = 0; i < 30; i++) {
			wait(MINUTE)
			if (await breaker.refused(`page ${i}`)) await breaker.testPassed()
			expect(await breaker.pausedFor()).toBe(0)
		}

		wait(HOUR)
		await breaker.refused('last')
		expect(await pausedMinutes()).toBe(1)
	})

	it('stops for a minute because of one refused page, also after InSIS made us wait for long', async () => {
		await breaker.limited(5)
		for (let i = 0; i < 4; i++) {
			await takeTest()
			await breaker.limited(5)
		}
		expect(await pausedMinutes()).toBe(64)
		await takeTest()
		await breaker.testPassed()

		wait(HOUR)
		await breaker.refused('page')
		expect(await pausedMinutes()).toBe(1)
	})

	it('reports a pause once, with its real length, when InSIS names a longer one than ours', async () => {
		await breaker.limited(5)
		await takeTest()
		const reports = vi.mocked(logger.warn)
		reports.mockClear()
		await breaker.limited(600)
		expect(await pausedMinutes()).toBe(10)
		expect(reports.mock.calls.map(([fields]) => fields)).toEqual([{ reason: 'limited', pause_seconds: 600 }])
	})

	it('asks for a test when five different pages are refused after a good one', async () => {
		await breaker.refused('first')
		await takeTest()
		await breaker.testPassed()
		wait(MINUTE)

		const answers = []
		for (let i = 0; i < 5; i++) answers.push(await breaker.refused(`page ${i}`))
		expect(answers).toEqual([false, false, false, false, true])
		await breaker.testFailed('refused')
		expect(await pausedMinutes()).toBe(1)
	})

	it('lets one request test InSIS after a pause and holds the others until it is answered', async () => {
		await breaker.refused('page')
		await takeTest()
		expect(await breaker.admit()).toMatchObject({ isTest: false })
		expect((await breaker.admit()).waitMs).toBeGreaterThan(0)

		await breaker.testPassed()
		expect(await breaker.admit()).toEqual({ waitMs: 0, isTest: false })
	})

	it('is moved by nothing but the test while the test runs', async () => {
		await breaker.refused('page')
		await takeTest()
		for (let i = 0; i < 10; i++) await breaker.unusable(`late ${i}`)
		await breaker.usable()
		expect(await breaker.pausedFor()).toBe(0)
		expect((await breaker.admit()).waitMs).toBeGreaterThan(0)
	})

	it('gives the test to another request when the first one never came back', async () => {
		await breaker.refused('page')
		await takeTest()
		wait(2 * MINUTE)
		expect(await breaker.admit()).toEqual({ waitMs: 0, isTest: true })
	})

	it('starts from the shortest pause again after a good test', async () => {
		for (const start of [() => breaker.testFailed('unusable'), () => breaker.refused('page')]) {
			await start()
			await takeTest()
			await breaker.testFailed('unusable')
			expect(await pausedMinutes()).toBe(4)
			await takeTest()
			await breaker.testPassed()
		}
		await breaker.testFailed('unusable')
		expect(await pausedMinutes()).toBe(1)
	})

	it('remembers for half a day that InSIS limited us, because one good page says nothing about our rate', async () => {
		expect(await breaker.limited(undefined)).toBe(60)
		await takeTest()
		await breaker.testPassed()
		expect(await breaker.limited(undefined)).toBe(240)

		await takeTest()
		await breaker.testPassed()
		wait(13 * HOUR)
		expect(await breaker.limited(undefined)).toBe(60)
	})

	it.each([1, 2, 3, 4, 5, 6])('leaves nothing for ever when the process ends after %i commands of a pause', async commands => {
		redis.current.commandsLeft = commands
		await breaker.refused('page')
		expect(redis.current.endless()).toEqual([])
	})

	it('never shortens a longer break InSIS asked for', async () => {
		expect(await breaker.limited(7200)).toBe(7200)
		expect(await breaker.limited(5)).toBe(7200)
		await breaker.refused('page')
		expect(await pausedMinutes()).toBe(120)
	})
})

describe('InSIS breaker for courses in bulk', () => {
	const failCourses = async (count: number) => {
		for (let i = 0; i < count; i++) await breaker.bulkCourseUnusable(String(i))
	}
	const heldMinutes = async () => (await breaker.holdBulkCourse()) / MINUTE

	it('holds them back after fifty different unusable ones in a row, and nothing else', async () => {
		await failCourses(49)
		await failCourses(49)
		expect(await breaker.holdBulkCourse()).toBe(0)

		await failCourses(50)
		expect(await heldMinutes()).toBe(1)
		expect(await breaker.pausedFor()).toBe(0)
		expect(await breaker.admit()).toEqual({ waitMs: 0, isTest: false })
		expect(await breaker.state()).toEqual({ open: true, pausedSeconds: 60 })
	})

	it('does not begin a pause because of repeats, which are all of broken pages', async () => {
		for (let i = 0; i < 60; i++) await breaker.bulkCourseUnusable(String(i), true)
		expect(await breaker.holdBulkCourse()).toBe(0)
	})

	it('starts counting again after one good course page', async () => {
		await failCourses(49)
		await breaker.courseUsable()
		await failCourses(49)
		expect(await breaker.holdBulkCourse()).toBe(0)
	})

	it('lets one through after the pause, and waits longer each time it is unusable', async () => {
		await failCourses(50)
		const pauses = []
		for (let i = 0; i < 6; i++) {
			const { pausedSeconds } = await breaker.state()
			pauses.push(pausedSeconds / 60)
			wait(pausedSeconds * 1000)
			expect(await breaker.holdBulkCourse()).toBe(0)
			expect(await breaker.holdBulkCourse()).toBeGreaterThan(0)
			await failCourses(1)
		}
		expect(pauses).toEqual([1, 4, 16, 64, 256, 360])
	})

	it('ends at once with a good course page, and a course held for long looks again within the hour', async () => {
		await failCourses(50)
		for (let i = 0; i < 4; i++) {
			wait((await breaker.state()).pausedSeconds * 1000)
			await failCourses(1)
		}
		expect(await heldMinutes()).toBe(60)

		await breaker.courseUsable()
		expect(await breaker.holdBulkCourse()).toBe(0)
		expect(await breaker.state()).toMatchObject({ open: false })
	})

	it('leaves nothing for ever when the process ends in the middle of a pause', async () => {
		for (let commands = 1; commands < 8; commands++) {
			redis.current.clear()
			await failCourses(49)
			// The three commands that count the last page come first.
			redis.current.commandsLeft = 3 + commands
			await breaker.bulkCourseUnusable('last')
			expect(redis.current.endless()).toEqual([])
		}
	})
})

describe('breaker metrics', () => {
	it('show the state, and nothing while Redis does not answer', async () => {
		observeInSISBreaker(() => breaker.state())
		const server = startMetricsServer(0)
		await new Promise(resolve => server.once('listening', resolve))
		const scrape = async () => {
			const text = await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/metrics`)).text()
			return text.split('\n').filter(line => /^scraper_insis_(?:breaker|pause_)/.test(line))
		}

		expect(await scrape()).toEqual(['scraper_insis_breaker_open 0', 'scraper_insis_pause_remaining_seconds 0'])
		await breaker.refused('page')
		expect(await scrape()).toEqual(['scraper_insis_breaker_open 1', 'scraper_insis_pause_remaining_seconds 60'])
		wait(MINUTE)
		expect(await scrape()).toEqual(['scraper_insis_breaker_open 1', 'scraper_insis_pause_remaining_seconds 0'])

		redis.current.broken = true
		expect(await scrape()).toEqual([])
		server.close()
	})
})
