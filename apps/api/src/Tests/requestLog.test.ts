import type { AddressInfo } from 'node:net'
import express from 'express'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const HOUR_MS = 3_600_000
const lines = vi.hoisted(() => [] as Record<string, unknown>[])
vi.mock('@api/logger', () => {
	const write = (line: Record<string, unknown>) => void lines.push(line)
	const logger = { error: write, warn: write, info: write, debug: write }
	return { logger: { ...logger, child: () => logger } }
})

/** Redis with the few commands the error log uses, expiry included. */
const redis = vi.hoisted(() => {
	const lists = new Map<string, string[]>()
	const hashes = new Map<string, Record<string, string>>()
	const expiry = new Map<string, number>()
	const dropExpired = () => {
		for (const [key, at] of expiry) {
			if (at > Date.now()) continue
			for (const store of [lists, hashes, expiry]) store.delete(key)
		}
	}
	const commands = {
		hincrby: (key: string, field: string, by: number) => {
			const hash = hashes.get(key) ?? {}
			hashes.set(key, { ...hash, [field]: String(Number(hash[field] ?? 0) + by) })
		},
		expire: (key: string, seconds: number, mode?: 'NX') => {
			if (mode !== 'NX' || !expiry.has(key)) expiry.set(key, Date.now() + seconds * 1000)
		},
		lpush: (key: string, value: string) => void lists.set(key, [value, ...(lists.get(key) ?? [])]),
		ltrim: (key: string, from: number, to: number) => void lists.set(key, (lists.get(key) ?? []).slice(from, to + 1))
	}
	const multi = () => {
		dropExpired()
		const chain: Record<string, unknown> = { exec: () => Promise.resolve([]) }
		for (const [name, run] of Object.entries(commands))
			chain[name] = (...args: never[]) => {
				;(run as (...args: never[]) => void)(...args)
				return chain
			}
		return chain
	}
	return {
		lists,
		hashes,
		expiry,
		multi,
		lrange: (key: string, from: number, to: number) => (dropExpired(), Promise.resolve((lists.get(key) ?? []).slice(from, to + 1))),
		hgetall: (key: string) => (dropExpired(), Promise.resolve(hashes.get(key) ?? {}))
	}
})
vi.mock('@api/clients', () => ({ redis }))

const { default: LoggerAPIContext } = await import('../Context/LoggerAPIContext')
const { default: LoggerMiddleware } = await import('../Middlewares/LoggerMiddleware')
const { ErrorLogService } = await import('../Services/ErrorLogService')

const app = express()
app.set('trust proxy', 1)
app.use(LoggerMiddleware)
app.post('/courses', express.json(), (req, res) => {
	LoggerAPIContext.add({ body: req.body as unknown, courses_count: 3 })
	res.status(Number(req.query.status)).json({})
})
app.get('/{*any}', (_req, res) => void res.status(404).json({}))
const server = app.listen(0)
const address = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`
const search = (status: number) =>
	fetch(`${address()}/courses?status=${status}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.77' },
		body: JSON.stringify({ completed_course_idents: ['PRIVATE1'] })
	})

afterAll(() => void server.close())
beforeEach(() => {
	vi.useRealTimers()
	lines.length = 0
	for (const store of [redis.lists, redis.hashes, redis.expiry]) store.clear()
})

describe('what is kept about a request', () => {
	it.each([200, 403, 500])('is one line without the body and the address: %i', async status => {
		await search(status)
		await vi.waitFor(() => expect(lines).toHaveLength(1))

		expect(lines[0]).toMatchObject({ path: '/courses', status_code: status, courses_count: 3 })
		expect(JSON.stringify(lines)).not.toMatch(/PRIVATE1|203\.0\.113\.77/)
	})

	it.each(['/share/PRIVATE1', '/ical/PRIVATE1', '/SHARE/PRIVATE1', '/share/%50RIVATE1.ics'])('names no shared link: %s', async path => {
		await fetch(`${address()}${path}`)
		await vi.waitFor(async () => expect(await ErrorLogService.recent(50)).toHaveLength(1))

		expect(lines[0].path).toMatch(/^\/(share|ical)\/\[id\]$/i)
		expect(JSON.stringify([lines, ...redis.lists.values()])).not.toContain('RIVATE1')
	})

	it('is one error entry with no more than the network', async () => {
		await search(403)
		await vi.waitFor(async () => expect(await ErrorLogService.recent(50)).toHaveLength(1))

		const kept = JSON.stringify([...redis.lists.values(), ...redis.hashes.values()])
		expect(kept).toContain('203.0.113.0/24')
		expect(kept).not.toMatch(/PRIVATE1|203\.0\.113\.77/)
		expect((await ErrorLogService.hourly()).at(-1)?.byStatus).toEqual({ 403: 1 })
	})
})

it('forgets an error after a day, however many follow it', async () => {
	const start = Date.UTC(2026, 8, 1, 10, 30)
	vi.useFakeTimers({ toFake: ['Date'], now: start })
	const record = (path: string) => ErrorLogService.record({ status: 500, method: 'GET', path, duration_ms: 1, timestamp: new Date().toISOString() })

	await record('/first')
	vi.setSystemTime(start + HOUR_MS / 3)
	await record('/same-hour')
	for (let hour = 1; hour <= 23; hour++) {
		vi.setSystemTime(start + hour * HOUR_MS)
		await record(`/later-${hour}`)
	}
	expect((await ErrorLogService.recent(200)).at(-1)?.path).toBe('/first')

	vi.setSystemTime(start + 24 * HOUR_MS)
	await record('/last')
	const kept = await ErrorLogService.recent(200)

	expect(kept[0].path).toBe('/last')
	expect(kept.map(error => error.path)).not.toContain('/first')
	expect(JSON.stringify([...redis.lists.values()])).not.toContain('/first')
})
