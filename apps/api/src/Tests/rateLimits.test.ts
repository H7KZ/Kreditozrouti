import type { AddressInfo } from 'node:net'
import express from 'express'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

/** The one command the limiters send, with an outage at the flip of a switch. */
const redis = vi.hoisted(() => {
	const counters = new Map<string, number>()
	const state = { failure: null as Error | null, status: 'ready' }
	return {
		counters,
		state,
		client: {
			get status() {
				return state.status
			},
			defineCommand: () => undefined,
			rlflxIncr: ([key, points, seconds]: string[]) => {
				if (state.failure) return Promise.reject(state.failure)
				counters.set(key, (counters.get(key) ?? 0) + Number(points))
				return Promise.resolve([counters.get(key), Number(seconds) * 1000 - 500])
			}
		}
	}
})
vi.mock('@api/clients', () => ({ redis: redis.client }))
vi.mock('@api/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const { LIMITS } = await import('../Config/limits')
const { ErrorHandler } = await import('../Handlers/ErrorHandler')
const limits = await import('../Middlewares/RateLimitMiddleware')

const app = express()
app.set('trust proxy', 1)
app.post('/share', limits.shareRateLimit, (_req, res) => void res.status(201).end())
app.post('/ical', limits.icalRateLimit, (_req, res) => void res.status(201).end())
app.post('/optimize', limits.optimizeRateLimit, (_req, res) => void res.end())
app.post('/bug-report', limits.bugReportRateLimit, (_req, res) => void res.end())
app.get('/studolog', limits.studologRateLimit, (_req, res) => void res.end())
app.post('/scrape/:id', limits.scraperRateLimit(), (_req, res) => void res.status(202).end())
app.use(ErrorHandler)
const server = app.listen(0)
afterAll(() => void server.close())

let visitor = 0
const newVisitor = () => `198.51.100.${++visitor}`
const ask = (path: string, address: string) =>
	fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
		method: path === '/studolog' ? 'GET' : 'POST',
		headers: { 'x-forwarded-for': address }
	})
async function statuses(path: string, address: string, times: number): Promise<number[]> {
	const answers: number[] = []
	for (let i = 0; i < times; i++) answers.push((await ask(path, address)).status)
	return answers
}

const outages: [string, () => void][] = [
	['away', () => (redis.state.status = 'reconnecting')],
	['slow', () => (redis.state.failure = new Error('Command timed out'))],
	['full', () => (redis.state.failure = new Error("OOM command not allowed when used memory > 'maxmemory'."))]
]

beforeEach(() => {
	redis.counters.clear()
	redis.state.failure = null
	redis.state.status = 'ready'
})

describe('a visitor over the limit', () => {
	it('hears when it ends', async () => {
		const address = newVisitor()
		expect(await statuses('/share', address, LIMITS.share.points)).not.toContain(429)
		const refused = await ask('/share', address)

		expect(refused.status).toBe(429)
		expect(refused.headers.get('retry-after')).toBe('60')
		expect(await refused.json()).toMatchObject({ type: 'RATE_LIMITED', code: '429000', message: LIMITS.share.message })
		expect((await ask('/share', newVisitor())).status).toBe(201)
	})

	it('counts all addresses of an IPv6 network together', async () => {
		const answers = []
		for (let i = 0; i <= LIMITS.bugReport.points; i++) answers.push((await ask('/bug-report', `2001:db8:0:1::${i + 1}`)).status)

		expect(answers.at(-1)).toBe(429)
		expect((await ask('/bug-report', '2001:db8:0:2::1')).status).toBe(200)
	})
})

describe('the refresh of a course', () => {
	const refresh = (id: string, address: string) => ask(`/scrape/${encodeURIComponent(id)}`, address).then(response => response.status)

	it('costs nothing when there is no such number', async () => {
		const address = newVisitor()
		for (const id of ['abc', '-1', '0', '1.5', 'NaN', '1e999']) expect(await refresh(id, address), id).toBe(403)

		expect(redis.counters.size).toBe(0)
		for (const id of ['11', '12', '13']) expect(await refresh(id, address)).toBe(202)
	})

	it('costs a visitor over their limit nothing but their own', async () => {
		const address = newVisitor()
		for (const id of ['21', '22', '23']) await refresh(id, address)
		const before = [...redis.counters.keys()]

		expect(await refresh('24', address)).toBe(429)
		expect([...redis.counters.keys()]).toEqual(before)
	})

	it('counts the visitors of one IPv6 network together, and mapped IPv4 addresses one by one', async () => {
		const answers = []
		for (const [i, address] of ['2001:db8:0:1:1::1', '2001:0db8:0:1::2', '2001:DB8::1:3:0:0:3', '2001:db8:0:1:4::4'].entries())
			answers.push(await refresh(String(31 + i), address))
		expect(answers).toEqual([202, 202, 202, 429])

		for (let i = 1; i <= 4; i++) expect(await refresh(String(40 + i), `::ffff:10.0.0.${i}`)).toBe(202)
	})
})

it('keeps its counters where no stored timetable or calendar can be read', async () => {
	for (const path of ['/share', '/ical', '/optimize', '/bug-report', '/studolog', '/scrape/9']) await ask(path, newVisitor())

	expect(redis.counters.size).toBeGreaterThan(5)
	for (const key of redis.counters.keys()) expect(key).toMatch(/^limit:/)
})

describe.each(outages)('while Redis is %s', (_name, begin) => {
	it.each(['/share', '/ical', '/scrape/1'])('%s, which needs it, says that it is unavailable, never "too many"', async path => {
		begin()
		const refused = await ask(path, newVisitor())

		expect(refused.status).toBe(503)
		expect(await refused.json()).toMatchObject({ type: 'UNAVAILABLE' })
	})

	it('the rest goes on, still counted', async () => {
		begin()
		for (const path of ['/optimize', '/studolog', '/bug-report']) expect((await ask(path, newVisitor())).status).toBe(200)

		const answers = await statuses('/bug-report', newVisitor(), LIMITS.bugReport.points + 1)
		expect(answers.filter(status => status === 429)).toHaveLength(1)
	})
})
