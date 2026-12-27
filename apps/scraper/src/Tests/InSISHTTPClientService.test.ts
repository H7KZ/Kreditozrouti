import { createServer } from 'node:http'
import type { RequestListener, Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { InSISRateLimitError } from '../Errors/InSISErrors'
import { FakeRedis } from './fakeRedis'

const insis = vi.hoisted(() => ({ baseDomain: '', defaultReferrer: 'https://insis.vse.cz', requestTimeoutMs: 30_000 }))
const limiter = vi.hoisted(() => ({ acquireInSISRequestSlot: vi.fn(() => Promise.resolve(false)) }))
const redis = vi.hoisted(() => ({ current: null as unknown as FakeRedis }))

vi.mock('@scraper/Config/Config', () => ({ default: { insis, build: {} } }))
vi.mock('@scraper/clients', async () => {
	const { FakeRedis } = await import('./fakeRedis')
	redis.current = new FakeRedis()
	return { redis: redis.current }
})
vi.mock('@scraper/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn() } }))
vi.mock('@scraper/Context/LoggerJobContext', () => ({ default: { add: vi.fn() } }))
vi.mock('@scraper/Services/InSISRateLimitService', () => limiter)

const { assertInSISUrl, createInSISClient } = await import('../Services/InSISHTTPClientService')

const read = (html: string) => html
const pausedSeconds = async () => Math.ceil((await redis.current.pttl('scraper:insis:paused')) / 1000)

describe('InSIS HTTP client', () => {
	let server: Server
	let answer: RequestListener
	let requests = 0

	beforeAll(() => {
		server = createServer((req, res) => {
			requests++
			answer(req, res)
		})
		return new Promise<() => void>(resolve => {
			server.listen(0, '127.0.0.1', () => {
				insis.baseDomain = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
				resolve(() => server.close())
			})
		})
	})

	beforeEach(() => {
		requests = 0
		redis.current.clear()
	})

	afterEach(() => vi.clearAllMocks())

	it('refuses other hosts before spending a request', async () => {
		const result = await createInSISClient().get('https://example.com/', read)

		expect(result.success).toBe(false)
		expect(limiter.acquireInSISRequestSlot).not.toHaveBeenCalled()
		expect(() => assertInSISUrl(`${insis.baseDomain}.example.com/`)).toThrow('outside InSIS')
	})

	it('does not follow a redirect to another host', async () => {
		let elsewhere = 0
		const other = createServer((_req, res) => {
			elsewhere++
			res.end()
		})
		await new Promise<void>(resolve => {
			other.listen(0, '127.0.0.1', resolve)
		})
		answer = (_req, res) => res.writeHead(302, { Location: `http://127.0.0.1:${(other.address() as AddressInfo).port}/` }).end()

		const result = await createInSISClient().get(`${insis.baseDomain}/`, read)

		other.close()
		expect(result).toMatchObject({ success: false, status: 302 })
		expect(requests).toBe(1)
		expect(elsewhere).toBe(0)
	})

	it.each([
		[429, '120', 120],
		[429, undefined, 60],
		[429, '172800', 172_800],
		[429, '999999999', 604_800],
		[503, 'soon', 60],
		[503, '30', 30]
	])('pauses every replica on %i with Retry-After %s', async (status, header, seconds) => {
		answer = (_req, res) => res.writeHead(status, header ? { 'Retry-After': header } : {}).end()

		const result = await createInSISClient().get(`${insis.baseDomain}/`, read)

		expect(result).toMatchObject({ success: false, retryAfter: seconds })
		expect(await pausedSeconds()).toBe(seconds)
		// Asking again at once is what InSIS just refused.
		expect(requests).toBe(1)
	})

	it('retries a server error without a Retry-After, then reports an ordinary failure', async () => {
		answer = (_req, res) => res.writeHead(503).end()

		const result = await createInSISClient().get(`${insis.baseDomain}/`, read)

		expect(result).toMatchObject({ success: false, status: 503 })
		expect(result).not.toHaveProperty('retryAfter')
		expect(requests).toBe(2)
		expect(await pausedSeconds()).toBeLessThanOrEqual(0)
	})

	it('reports a pause another replica started, so the job is delayed', async () => {
		limiter.acquireInSISRequestSlot.mockRejectedValueOnce(new InSISRateLimitError(42))

		expect(await createInSISClient().get(`${insis.baseDomain}/`, read)).toMatchObject({ success: false, retryAfter: 42 })
		expect(requests).toBe(0)
	})

	it('skips a broken page of a batch, but not a pause, which would skip them all', async () => {
		answer = (_req, res) => res.writeHead(404).end()
		expect(await createInSISClient().getSilent(`${insis.baseDomain}/`, read)).toBeNull()

		limiter.acquireInSISRequestSlot.mockRejectedValueOnce(new InSISRateLimitError(42))
		await expect(createInSISClient().getSilent(`${insis.baseDomain}/`, read)).rejects.toBeInstanceOf(InSISRateLimitError)
	})
})
