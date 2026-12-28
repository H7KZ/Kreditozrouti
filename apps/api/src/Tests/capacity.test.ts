import type { Request, Response } from 'express'
import type { AddressInfo } from 'node:net'
import express from 'express'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErrorHandler } from '../Handlers/ErrorHandler'
import { createCapacity } from '../Utils/capacity'

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const servers: { close: () => void; closeAllConnections: () => void }[] = []
afterEach(() =>
	servers.splice(0).forEach(server => {
		server.closeAllConnections()
		server.close()
	})
)

/** Work that goes on until the test ends it, so that nothing here depends on the speed of the computer. */
function longWork() {
	const { promise: ended, resolve: end } = Promise.withResolvers<void>()
	return { ended, end }
}

function serve(options: Partial<Parameters<typeof createCapacity>[0]>, work: number | Promise<void>) {
	const seen = { atOnce: 0, most: 0, started: 0 }
	const within = createCapacity({ slots: 1, maxWaitMs: 10_000, answerWithinMs: 15_000, ...options })
	const app = express().set('trust proxy', 1)
	const handler = within(async (_req, res) => {
		seen.started++
		seen.most = Math.max(seen.most, ++seen.atOnce)
		await (typeof work === 'number' ? sleep(work) : work)
		seen.atOnce--
		res.json({ ok: true })
	})
	app.get('/', handler)
	app.use(ErrorHandler)
	const server = app.listen(0)
	servers.push(server)

	const ask = async (signal?: AbortSignal, address = '192.0.2.1') => {
		const start = Date.now()
		const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { signal, headers: { 'x-forwarded-for': address } })
		return { status: response.status, retryAfter: response.headers.get('retry-after'), ms: Date.now() - start }
	}
	return { ask, seen }
}

describe('a server at its limit', () => {
	it('works on no more requests than it has slots, and answers those that can wait', async () => {
		const { ask, seen } = serve({ slots: 2 }, 50)
		const answers = await Promise.all(Array.from({ length: 6 }, () => ask()))

		expect(answers.map(answer => answer.status)).toEqual(Array(6).fill(200))
		expect(seen.most).toBe(2)
	})

	it('refuses who waited too long, and serves the next ones', async () => {
		const work = longWork()
		const { ask, seen } = serve({ maxWaitMs: 300 }, work.ended)
		const first = ask()
		await vi.waitFor(() => expect(seen.atOnce).toBe(1))
		const second = await ask()

		expect(second).toMatchObject({ status: 503, retryAfter: '5' })
		expect(second.ms).toBeGreaterThan(250)
		expect(seen).toMatchObject({ started: 1, atOnce: 1 })
		work.end()
		expect((await first).status).toBe(200)
		expect((await ask()).status).toBe(200)
	})

	it('refuses nobody who can still be answered, however long the others in line have waited', async () => {
		const { ask } = serve({ maxWaitMs: 2000 }, 800)
		const early = [ask(), ask()]
		await sleep(660)
		const late = await ask()

		expect(late.status).toBe(200)
		expect((await Promise.all(early)).map(answer => answer.status)).toEqual([200, 200])
	})

	it('answers in time even when the work does not end, and keeps the slot until it does', async () => {
		const work = longWork()
		const { ask, seen } = serve({ maxWaitMs: 300, answerWithinMs: 100 }, work.ended)

		expect((await ask()).status).toBe(503)
		expect(seen.atOnce).toBe(1)
		expect((await ask()).status).toBe(503)
		expect(seen.started).toBe(1)

		work.end()
		await vi.waitFor(() => expect(seen.atOnce).toBe(0))
		await ask()
		expect(seen).toMatchObject({ started: 2, most: 1 })
	})

	it('uses every slot, and lets others past an address that holds its share', async () => {
		const order: string[] = []
		const turns = Array.from({ length: 4 }, longWork)
		const within = createCapacity({ slots: 2, slotsPerVisitor: 1, maxWaitMs: 10_000, answerWithinMs: 15_000 })
		const search = (ip: string) =>
			within(async () => {
				order.push(ip)
				await turns[order.length - 1].ended
			})({ ip } as Request, { locals: {}, once: vi.fn(), off: vi.fn() } as unknown as Response)

		const crowd = ['192.0.2.1', '192.0.2.1', '192.0.2.1'].map(search)
		const other = search('192.0.2.2')
		await vi.waitFor(() => expect(order).toEqual(['192.0.2.1', '192.0.2.1']))

		turns[0].end()
		await vi.waitFor(() => expect(order).toEqual(['192.0.2.1', '192.0.2.1', '192.0.2.2']))
		turns.forEach(turn => turn.end())
		await Promise.all([...crowd, other])
		expect(order).toHaveLength(4)
	})

	it('does not work for somebody who left while waiting', async () => {
		const work = longWork()
		const { ask, seen } = serve({}, work.ended)
		const first = ask()
		await vi.waitFor(() => expect(seen.atOnce).toBe(1))
		const controller = new AbortController()
		const gone = ask(controller.signal).catch(() => 'gone')
		// Time to arrive and wait, and then for the server to notice that nobody waits any more.
		await sleep(100)
		controller.abort()
		expect(await gone).toBe('gone')
		await sleep(100)

		work.end()
		expect((await first).status).toBe(200)
		expect(seen.started).toBe(1)
		expect((await ask()).status).toBe(200)
	})
})
