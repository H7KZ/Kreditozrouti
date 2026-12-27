import type { AddressInfo } from 'node:net'
import express from 'express'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'

const stores = vi.hoisted(() => ({ mysql: () => Promise.resolve() as Promise<unknown>, redis: () => Promise.resolve() as Promise<unknown> }))
vi.mock('@api/clients', () => ({ mysql: {}, redis: { ping: () => stores.redis() } }))
vi.mock('kysely', () => ({ sql: () => ({ execute: () => stores.mysql() }) }))

const { default: HealthRoutes } = await import('../Routes/HealthRoutes')
const { HealthService } = await import('../Services/HealthService')
const { drainAndClose } = await import('../Utils/shutdown')

const app = express().use(HealthRoutes)
app.get('/work', (_req, res) => void setTimeout(() => res.send('done'), 50))
const server = app.listen(0)
const ask = async (path: string) => {
	const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { headers: { connection: 'close' } })
	return { status: response.status, body: await response.text() }
}
const down = () => Promise.reject(new Error('connect ECONNREFUSED 10.0.0.5'))

afterAll(() => void server.close())
beforeEach(() => {
	stores.mysql = () => Promise.resolve()
	stores.redis = () => Promise.resolve()
})

it('keeps a replica in the router while a store is away, and shows which one', async () => {
	expect((await ask('/ready')).status).toBe(200)

	stores.redis = down
	expect(await ask('/ready')).toEqual({ status: 503, body: JSON.stringify({ status: 'degraded', mysql: 'up', redis: 'down' }) })
	expect((await ask('/serving')).status).toBe(200)

	stores.mysql = down
	expect((await ask('/ready')).body).toContain('"mysql":"down"')
	expect((await ask('/serving')).status).toBe(200)
	expect((await ask('/health')).status).toBe(200)
})

it('asks the stores once for everybody who asks at the same time', async () => {
	const ping = vi.fn(() => new Promise(resolve => setTimeout(resolve, 50)))
	stores.redis = ping
	await Promise.all([ask('/ready'), ask('/ready'), ask('/ready')])

	expect(ping).toHaveBeenCalledOnce()
})

it('says that it stops, serves on until the router has noticed, and only then closes', async () => {
	let isClosed = false
	const closed = drainAndClose(server, { announce: () => HealthService.announceStop(), drainMs: 300, closeMs: 1000 }).then(() => (isClosed = true))

	expect((await ask('/serving')).status).toBe(503)
	expect((await ask('/ready')).status).toBe(503)
	expect(await ask('/work')).toEqual({ status: 200, body: 'done' })
	expect(isClosed).toBe(false)

	await closed
	await expect(ask('/work')).rejects.toThrow()
})
