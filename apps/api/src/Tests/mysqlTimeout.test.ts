import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { sql } from 'kysely'
import { afterAll, expect, it, vi } from 'vitest'

/** Accepts connections and never says a word, as a paused MySQL does. */
const silent = createServer().listen(0, '127.0.0.1')
afterAll(() => {
	vi.unstubAllEnvs()
	silent.close()
})

it('gives up on a silent MySQL early enough for a query to follow within the 10 seconds a browser waits', async () => {
	if (!silent.listening) await new Promise(resolve => silent.once('listening', resolve))
	silent.on('connection', socket => socket.on('error', () => undefined))
	vi.stubEnv('MYSQL_URI', `mysql://test@127.0.0.1:${(silent.address() as AddressInfo).port}/test`)
	const { mysql } = await import('../clients/mysql')

	const started = Date.now()
	await expect(sql`select 1`.execute(mysql)).rejects.toThrow(/ETIMEDOUT/)
	expect(Date.now() - started).toBeLessThan(5000)
}, 15_000)
