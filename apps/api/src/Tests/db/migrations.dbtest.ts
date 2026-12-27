import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import path from 'node:path'
import type { ChildProcess } from 'node:child_process'
import type { AddressInfo } from 'node:net'
import { sql } from 'kysely'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mysql } from '@api/clients'
import { createIndexSafe, createUniqueIndexSafe } from '@api/Database/migrations/utils'
import { migrate, migrationFiles } from './support'

const PREREQUISITES = '20261226000000_required_course_groups'
const BEFORE_PREREQUISITES = '20261219000001_studolog_ratings'

async function dropAllTables() {
	const { rows } = await sql<{ name: string }>`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()`.execute(mysql)
	// One connection, because the check is switched off per session.
	await mysql.connection().execute(async db => {
		await sql`SET FOREIGN_KEY_CHECKS = 0`.execute(db)
		for (const { name } of rows) await sql`DROP TABLE ${sql.table(name)}`.execute(db)
		await sql`SET FOREIGN_KEY_CHECKS = 1`.execute(db)
	})
}

async function freePort(): Promise<number> {
	const server = createServer().listen(0, '127.0.0.1')
	await once(server, 'listening')
	const { port } = server.address() as AddressInfo
	server.close()
	return port
}

async function indexNames(table: string): Promise<string[]> {
	const { rows } = await sql<{ name: string }>`
		SELECT DISTINCT index_name AS name FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ${table}
	`.execute(mysql)
	return rows.map(row => row.name)
}

beforeEach(dropAllTables)

describe('migrations', () => {
	it('build the schema from an empty database once', async () => {
		expect(await migrate()).toEqual(Object.keys(await migrationFiles()))
		expect(await migrate()).toEqual([])
	})

	describe('of two api processes that start together', () => {
		const running: ChildProcess[] = []
		afterEach(() => {
			for (const child of running.splice(0)) child.kill()
		})

		it('run once, and both processes become ready', async () => {
			const root = path.resolve(import.meta.dirname, '../../..')
			const output = ['', '']
			const ports = await Promise.all([freePort(), freePort()])
			for (const [index, port] of ports.entries()) {
				const child = spawn(process.execPath, ['dist/apps/api/src/index.js'], { cwd: root, env: { ...process.env, API_PORT: String(port) } })
				for (const stream of [child.stdout, child.stderr]) stream.on('data', data => (output[index] += String(data)))
				running.push(child)
			}

			for (const [index, port] of ports.entries()) {
				await expect
					.poll(
						() =>
							fetch(`http://127.0.0.1:${port}/ready`).then(
								res => res.status,
								() => running[index].exitCode ?? 'starting'
							),
						{ timeout: 50_000, interval: 250 }
					)
					.toBe(200)
			}
			const executed = output.map(text => [...text.matchAll(/migration "(\w+)" was executed/g)].map(match => match[1]))
			expect(executed.flat().sort()).toEqual(Object.keys(await migrationFiles()).sort())
			expect(executed.map(names => names.length).sort((a, b) => a - b)[0]).toBe(0)
		}, 60_000)
	})
})

describe('the migration that reads the stored prerequisites again', () => {
	const row = (id: number) => mysql.selectFrom('insis_courses').selectAll().where('id', '=', id).executeTakeFirstOrThrow()

	it('corrects wrong values, leaves the age of the data alone and changes nothing the second time', async () => {
		await migrate(BEFORE_PREREQUISITES)
		const age = '2026-06-01 10:00:00'
		await sql`INSERT INTO insis_courses (id, url, ident, prerequisites, blocked_by_course_idents, excluded_after_course_idents, updated_at) VALUES
			(1, 'https://example.test/1', '1MT401', 'nelze ( studovat po absolvování 1MT404 )', '["1MT404"]', NULL, ${age}),
			(2, 'https://example.test/2', '4IT102', 'studovat po absolvování 4IT101 nebo 4SA101', NULL, NULL, ${age}),
			(3, 'https://example.test/3', '4IT103', NULL, NULL, NULL, ${age})`.execute(mysql)

		expect(await migrate(PREREQUISITES)).toEqual([PREREQUISITES])

		expect(await row(1)).toMatchObject({ blocked_by_course_idents: null, excluded_after_course_idents: ['1MT404'], required_course_groups: null })
		expect(await row(2)).toMatchObject({ blocked_by_course_idents: ['4IT101', '4SA101'], required_course_groups: [['4IT101', '4SA101']] })
		const stored = await Promise.all([1, 2, 3].map(row))
		expect(stored.map(course => course.updated_at)).toEqual(Array(3).fill(new Date('2026-06-01T10:00:00Z')))

		const statements = await countUpdates(async () => (await migrationFiles())[PREREQUISITES].up(mysql))
		expect(statements).toBe(0)
		expect(await Promise.all([1, 2, 3].map(row))).toEqual(stored)
	})
})

/** How many UPDATE statements the server ran meanwhile; nothing else uses it during the tests. */
async function countUpdates(action: () => Promise<unknown>): Promise<number> {
	const read = async () => Number((await sql<{ Value: string }>`SHOW GLOBAL STATUS LIKE 'Com_update'`.execute(mysql)).rows[0].Value)
	const before = await read()
	await action()
	return (await read()) - before
}

describe('index helpers', () => {
	beforeEach(async () => {
		await sql`CREATE TABLE sample (id INT PRIMARY KEY, code INT)`.execute(mysql)
	})

	it('repeat without an error', async () => {
		for (let run = 0; run < 2; run++) {
			await createIndexSafe(mysql, 'idx_sample', 'sample', ['code'])
			await createUniqueIndexSafe(mysql, 'idx_sample_unique', 'sample', ['code'])
		}
		expect(await indexNames('sample')).toEqual(expect.arrayContaining(['idx_sample', 'idx_sample_unique']))
	})

	it('fail when duplicate rows keep a unique index from being created', async () => {
		await sql`INSERT INTO sample VALUES (1, 7), (2, 7)`.execute(mysql)
		await expect(createUniqueIndexSafe(mysql, 'idx_sample_unique', 'sample', ['code'])).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' })
	})
})
