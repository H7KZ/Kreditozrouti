import { RateLimiterMemory } from 'rate-limiter-flexible'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const limiter = vi.hoisted(() => ({ current: null as unknown as RateLimiterMemory }))

const stored = vi.hoisted(() => new Map<string, unknown>())
const findDue = vi.hoisted(() => vi.fn<() => Promise<string[]>>())
const markFailed = vi.hoisted(() => vi.fn<(ident: string) => Promise<void>>())
const deleteExpired = vi.hoisted(() => vi.fn<() => Promise<void>>())
const config = vi.hoisted(() => ({ studolog: { apiKey: 'test-key' } }))

vi.mock('@api/clients', () => ({ redis: {} }))
vi.mock('@api/Services/StudologRatingStore', () => ({
	StudologRatingStore: {
		find: (idents: string[]) => Promise.resolve(new Map(idents.filter(ident => stored.has(ident)).map(ident => [ident, stored.get(ident)]))),
		save: (ident: string, stats: unknown) => Promise.resolve(void stored.set(ident, stats)),
		deleteExpired,
		markFailed,
		findDue
	}
}))
vi.mock('@api/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn() } }))
vi.mock('@api/Config/Config', () => ({ default: config }))
vi.mock('rate-limiter-flexible', async original => {
	const actual = await original<typeof import('rate-limiter-flexible')>()
	return {
		...actual,
		// A plain function, because the service calls it with `new`.
		RateLimiterRedis: function (options: ConstructorParameters<typeof RateLimiterMemory>[0]) {
			limiter.current = new actual.RateLimiterMemory(options)
			return limiter.current
		}
	}
})

const { default: StudologService } = await import('../Services/StudologService')
const { default: RefreshStudologRatingsJob } = await import('../Jobs/RefreshStudologRatingsJob')

const upstream = vi.fn<typeof fetch>()
vi.stubGlobal('fetch', upstream)

const answer = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init)

describe('StudologService', () => {
	beforeEach(async () => {
		upstream.mockReset()
		stored.clear()
		await limiter.current.delete('all')
	})

	it('returns the rating, and null for an unknown, unrated or rotating subject', async () => {
		upstream.mockResolvedValueOnce(answer({ name: 'Programování', score: 4.2, difficulty: 'lehké' }))
		expect(await StudologService.getStats('4IT101')).toEqual({ score: 4.2, difficulty: 'lehké' })

		upstream.mockResolvedValueOnce(answer({}, { status: 404 }))
		expect(await StudologService.getStats('XXX')).toBeNull()

		upstream.mockResolvedValueOnce(answer({ score: null, difficulty: null }))
		expect(await StudologService.getStats('4IT102')).toBeNull()

		upstream.mockResolvedValueOnce(answer({ name: 'International Week - Topic', score: 5, difficulty: null }))
		expect(await StudologService.getStats('IW1')).toBeNull()
	})

	it('asks once per course and keeps the answer, also when there is no rating', async () => {
		upstream.mockResolvedValueOnce(answer({ score: 4.2, difficulty: 'lehké' })).mockResolvedValueOnce(answer({}, { status: 404 }))

		for (let i = 0; i < 2; i++) {
			expect(await StudologService.getStats('4IT101')).toEqual({ score: 4.2, difficulty: 'lehké' })
			expect(await StudologService.getStats('XXX')).toBeNull()
		}
		expect(upstream).toHaveBeenCalledTimes(2)
		expect(await StudologService.getKnownStats(['4IT101', 'XXX', 'NEW'])).toEqual(
			new Map([
				['4IT101', { score: 4.2, difficulty: 'lehké' }],
				['XXX', null]
			])
		)
	})

	it('stops asking before the quota of the key is spent', async () => {
		upstream.mockImplementation(() => Promise.resolve(answer({ score: 4, difficulty: null })))

		const results = await Promise.allSettled(Array.from({ length: 70 }, (_, i) => StudologService.getStats(`C${i}`)))

		expect(upstream.mock.calls.length).toBeLessThanOrEqual(60)
		expect(upstream).toHaveBeenCalledTimes(50)
		expect(results.filter(r => r.status === 'rejected')).toHaveLength(20)
		await expect(StudologService.getStats('LATE')).rejects.toMatchObject({ status: 429 })
	})

	it.each([
		['a limited answer', () => Promise.resolve(answer({}, { status: 429, headers: { 'Retry-After': '10' } }))],
		['a server error', () => Promise.resolve(answer({}, { status: 500 }))],
		['a network error', () => Promise.reject(new Error('offline'))]
	])('pauses every lookup after %s', async (_name, response) => {
		upstream.mockImplementationOnce(response)
		await expect(StudologService.getStats('4IT101')).rejects.toMatchObject({ status: 429 })
		await expect(StudologService.getStats('4IT102')).rejects.toMatchObject({ status: 429 })
		expect(upstream).toHaveBeenCalledTimes(1)
	})
})

describe('RefreshStudologRatingsJob', () => {
	beforeEach(async () => {
		upstream.mockReset()
		stored.clear()
		await limiter.current.delete('all')
	})

	it('replaces the ratings that are due', async () => {
		stored.set('A', { score: 2, difficulty: null })
		findDue.mockResolvedValue(['A', 'B'])
		upstream.mockImplementation(() => Promise.resolve(answer({ score: 4, difficulty: null })))

		await RefreshStudologRatingsJob()
		expect([...stored]).toEqual([
			['A', { score: 4, difficulty: null }],
			['B', { score: 4, difficulty: null }]
		])
	})

	it('stops asking when Studolog is limited, and keeps the old ratings', async () => {
		stored.set('B', { score: 2, difficulty: null })
		findDue.mockResolvedValue(['A', 'B', 'C'])
		upstream.mockResolvedValueOnce(answer({ score: 4, difficulty: null })).mockResolvedValue(answer({}, { status: 429 }))

		await RefreshStudologRatingsJob()
		expect(upstream).toHaveBeenCalledTimes(2)
		expect(stored.get('B')).toEqual({ score: 2, difficulty: null })
		expect(stored.has('C')).toBe(false)
	})

	it.each([
		['is refused', () => answer({}, { status: 422 })],
		['has an answer we cannot read', () => answer({ score: 'high' })]
	])('goes on with the others when one course %s, and puts that one aside', async (_name, broken) => {
		markFailed.mockClear()
		findDue.mockResolvedValue(['A', 'B', 'C'])
		upstream.mockResolvedValueOnce(broken()).mockImplementation(() => Promise.resolve(answer({ score: 4, difficulty: null })))

		await RefreshStudologRatingsJob()
		expect([...stored.keys()]).toEqual(['B', 'C'])
		expect(markFailed.mock.calls).toEqual([['A']])
	})

	it('puts the course aside when the lookup breaks, so the next run starts with another one', async () => {
		markFailed.mockClear()
		findDue.mockResolvedValue(['A', 'B'])
		upstream.mockRejectedValue(new TypeError('fetch failed'))

		await RefreshStudologRatingsJob()
		expect(upstream).toHaveBeenCalledTimes(1)
		expect(markFailed.mock.calls).toEqual([['A']])
	})

	it('deletes expired ratings even without a key, and asks for nothing', async () => {
		deleteExpired.mockClear()
		config.studolog.apiKey = ''
		await RefreshStudologRatingsJob()
		config.studolog.apiKey = 'test-key'
		expect(deleteExpired).toHaveBeenCalledTimes(1)
		expect(upstream).not.toHaveBeenCalled()
	})
})
