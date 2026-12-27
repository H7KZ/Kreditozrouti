import type { AddressInfo } from 'node:net'
import express, { Router } from 'express'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const lines = vi.hoisted(() => [] as Record<string, unknown>[])
vi.mock('@api/logger', () => {
	const write = (line: Record<string, unknown>) => void lines.push(line)
	const logger = { error: write, warn: write, info: write, debug: write }
	return { logger: { ...logger, child: () => logger } }
})
vi.mock('@api/Services/ErrorLogService', () => ({ ErrorLogService: { record: () => Promise.resolve() } }))

const { Errors } = await import('../Errors')
const { ErrorHandler } = await import('../Handlers/ErrorHandler')
const { ProblemHandler } = await import('../Handlers/ProblemHandler')
const { default: LoggerMiddleware } = await import('../Middlewares/LoggerMiddleware')
const { ParserJSONMiddleware } = await import('../Middlewares/ParserMiddleware')
const { default: RetryAfterMiddleware } = await import('../Middlewares/RetryAfterMiddleware')

const failures: Record<string, () => unknown> = {
	bug: () => new TypeError("Cannot read properties of undefined (reading 'secret')"),
	internal: () => Errors.internal('Unknown column secret in field list'),
	mysqlAway: () => Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:3306'), { code: 'ECONNREFUSED' }),
	mysqlFull: () => Object.assign(new Error('Too many connections'), { code: 'ER_CON_COUNT_ERROR' }),
	redisAway: () => new Error("Stream isn't writeable and enableOfflineQueue options is false"),
	redisFull: () => new Error("OOM command not allowed when used memory > 'maxmemory'."),
	upstream: () => Object.assign(new Error('Request failed with status code 404'), { status: 404 }),
	limited: () => Errors.rateLimited('Too many', undefined, { retryAfterSeconds: 42 })
}

const app = express()
app.use(RetryAfterMiddleware, LoggerMiddleware)
app.post('/body', ParserJSONMiddleware, (_req, res) => void res.json({ ok: true }))
app.get('/fail/:name', req => {
	throw failures[req.params.name]()
})
app.get('/own-429', (_req, res) => void res.status(429).json({ ok: false }))
const partner = Router()
partner.get('/fail/:name', req => {
	throw failures[req.params.name]()
})
partner.use(ProblemHandler)
app.use('/v1', partner)
app.use(ErrorHandler)

let server: ReturnType<typeof app.listen>
let origin = ''
beforeAll(async () => {
	server = app.listen(0)
	await new Promise(resolve => server.once('listening', resolve))
	origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => void server.close())
beforeEach(() => void (lines.length = 0))

const post = (body: string, headers = {}) => fetch(`${origin}/body`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body })

describe('a request that cannot be read', () => {
	it('is the mistake of the client, and its text is neither repeated nor logged', async () => {
		const response = await post('{"a": "PRIVATE')
		const text = await response.text()

		expect(response.status).toBe(400)
		expect(JSON.parse(text)).toMatchObject({ type: 'BAD_REQUEST' })
		expect(text).not.toContain('PRIVATE')
		expect(JSON.stringify(lines)).not.toContain('PRIVATE')
	})

	it('is refused with 413 when it is too large', async () => {
		const response = await post(JSON.stringify({ a: 'x'.repeat(3_000_000) }))

		expect(response.status).toBe(413)
		expect(await response.json()).toMatchObject({ type: 'PAYLOAD_TOO_LARGE' })
	})

	it('is refused with 415 when its encoding is unknown, and 400 when the address is broken', async () => {
		expect((await post('{}', { 'content-encoding': 'zip' })).status).toBe(415)
		expect((await fetch(`${origin}/fail/%E0`)).status).toBe(400)
	})
})

describe.each(['', '/v1'])('errors under "%s/"', base => {
	const fail = (name: string) => fetch(`${origin}${base}/fail/${name}`)

	it.each(['bug', 'internal', 'upstream'])('hides what went wrong inside: %s', async name => {
		const response = await fail(name)
		// The random id of the request may hold these digits by chance.
		const text = (await response.text()).replaceAll(/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/g, '')

		expect(response.status).toBe(500)
		expect(text).toContain('Internal server error')
		expect(text).not.toMatch(/secret|404/)
	})

	it.each(['mysqlAway', 'mysqlFull', 'redisAway', 'redisFull'])('says that it is worth coming back: %s', async name => {
		const response = await fail(name)

		expect(response.status).toBe(503)
		expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0)
		expect(await response.text()).not.toMatch(/10\.0\.0\.5|connections|OOM|Stream/)
	})

	it('passes on when a limit ends', async () => {
		const response = await fail('limited')

		expect(response.status).toBe(429)
		expect(response.headers.get('retry-after')).toBe('42')
	})

	it('logs one line per request, with the cause', async () => {
		await fail('bug')

		await vi.waitFor(() => expect(lines).toHaveLength(1))
		expect(lines[0]).toMatchObject({ status_code: 500, err: expect.any(TypeError) as TypeError })
	})
})

it('adds Retry-After to a refusal a route writes itself', async () => {
	expect((await fetch(`${origin}/own-429`)).headers.get('retry-after')).toBe('10')
})
