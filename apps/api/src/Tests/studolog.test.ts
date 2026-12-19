import { RateLimiterMemory } from 'rate-limiter-flexible'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const limiter = vi.hoisted(() => ({ current: null as unknown as RateLimiterMemory }))

vi.mock('@api/clients', () => ({ redis: {} }))
vi.mock('@api/logger', () => ({ logger: { warn: vi.fn() } }))
vi.mock('@api/Config/Config', () => ({ default: { studolog: { apiKey: 'test-key' } } }))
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

const upstream = vi.fn<typeof fetch>()
vi.stubGlobal('fetch', upstream)

const answer = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init)

describe('StudologService', () => {
	beforeEach(async () => {
		upstream.mockReset()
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
		['a broken answer', () => Promise.resolve(answer({ score: 'high' }))],
		['a network error', () => Promise.reject(new Error('offline'))]
	])('pauses every lookup after %s', async (_name, response) => {
		upstream.mockImplementationOnce(response)
		await expect(StudologService.getStats('4IT101')).rejects.toMatchObject({ status: 429 })
		await expect(StudologService.getStats('4IT102')).rejects.toMatchObject({ status: 429 })
		expect(upstream).toHaveBeenCalledTimes(1)
	})
})
