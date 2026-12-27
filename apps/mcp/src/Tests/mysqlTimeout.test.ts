import type { Connection } from 'mysql2'
import type { AddressInfo } from 'node:net'
import { sql } from 'kysely'
import { createServer } from 'mysql2'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

/** One more than the pool has, so that somebody waits for a connection. */
const CALLERS = 6

/** The server side of the driver, which its types leave out. */
type ServerConnection = Connection & {
	serverHandshake: (options: object) => void
	writeTextResult: (rows: object[], columns: object[]) => void
	writeOk: () => void
}

const TEXT_COLUMN = {
	catalog: 'def',
	schema: '',
	table: '',
	orgTable: '',
	name: 'text',
	orgName: 'text',
	characterSet: 33,
	columnLength: 300,
	columnType: 253,
	flags: 0,
	decimals: 0
}

let isSilent = false

/** A MySQL that answers a query with its own text. A connection used while it is silent never answers again, as after a lost network. */
const mysql = createServer((connection: Connection) => {
	const client = connection as ServerConnection
	let isLost = false
	client.on('error', () => undefined)
	client.serverHandshake({
		protocolVersion: 10,
		serverVersion: '9.7.0',
		connectionId: 1,
		statusFlags: 2,
		characterSet: 33,
		capabilityFlags: 0xffffff,
		authCallback: (_params: unknown, done: (error: null) => void) => done(null)
	})
	const answerOrNot = (query: string) => {
		isLost ||= isSilent
		if (isLost) return
		if (!/^select/i.test(query)) client.writeOk()
		else client.writeTextResult([{ text: query }], [TEXT_COLUMN])
	}
	client.on('query', answerOrNot)
	// Where the driver puts a `SET`.
	client.on('stmt_prepare', answerOrNot)
})

beforeAll(() => {
	mysql.listen(0)
	const { port } = (mysql as unknown as { _server: { address: () => AddressInfo } })._server.address()
	vi.stubEnv('MYSQL_URI', `mysql://test:test@127.0.0.1:${port}/test`)
})
afterAll(() => {
	vi.unstubAllEnvs()
	mysql.close(() => undefined)
})

it('gives everybody an error soon when MySQL falls silent, and right answers once it is back', async () => {
	const { db } = await import('../Database/client')
	const ask = (id: number) => sql<{ text: string }>`select ${sql.lit(id)}`.execute(db).then(({ rows }) => rows[0]?.text)
	const askAll = (from: number) => Promise.allSettled(Array.from({ length: CALLERS }, (_, i) => ask(from + i)))

	// Opens every connection of the pool while all is well.
	expect(await askAll(1)).toEqual(Array.from({ length: CALLERS }, (_, i) => ({ status: 'fulfilled', value: `select ${1 + i}` })))

	isSilent = true
	const outcome = await Promise.race([askAll(100), new Promise(resolve => setTimeout(resolve, 12_000, 'still waiting'))])
	expect(outcome).toEqual(Array.from({ length: CALLERS }, () => expect.objectContaining({ status: 'rejected' })))

	isSilent = false
	expect(await Promise.race([askAll(200), new Promise(resolve => setTimeout(resolve, 2000, 'still waiting'))])).toEqual(
		Array.from({ length: CALLERS }, (_, i) => ({ status: 'fulfilled', value: `select ${200 + i}` }))
	)
}, 30_000)
