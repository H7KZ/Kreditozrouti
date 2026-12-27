import type { AddressInfo } from 'node:net'
import { afterAll, expect, it } from 'vitest'
import { listen } from '../Utils/listen'

/** `idleConnTimeout` of Traefik, which the deployment leaves at its default. */
const TRAEFIK_KEEPS_IDLE_MS = 90_000

const server = await listen((_req, res) => void res.end('ok'), 0)
afterAll(() => void server.close())

it('fails to start when the port is taken, instead of running without one', async () => {
	await expect(listen(() => undefined, (server.address() as AddressInfo).port)).rejects.toMatchObject({ code: 'EADDRINUSE' })
})

it('leaves it to the router to close an idle connection', async () => {
	const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
	expect(await response.text()).toBe('ok')
	expect(server.keepAliveTimeout).toBeGreaterThan(TRAEFIK_KEEPS_IDLE_MS)
	expect(server.headersTimeout).toBeGreaterThan(server.keepAliveTimeout)
})
