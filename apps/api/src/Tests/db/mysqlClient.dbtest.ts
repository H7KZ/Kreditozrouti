import { mysqlConnectionOptions } from '@kreditozrouti/core/db'
import { sql } from 'kysely'
import { createConnection } from 'mysql2/promise'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mysql } from '@api/clients'
import { connectForMigrations } from '@api/clients/mysql'
import { logger } from '@api/logger'
import CourseService from '@api/Services/CourseService'
import { migrate } from './support'

/** The web app gives up on a request after this long and blames the visitor's connection. */
const BROWSER_LIMIT_MS = 10_000

beforeAll(async () => {
	await migrate()
})
afterEach(() => {
	vi.restoreAllMocks()
})

describe('a course search', () => {
	it('fails before the browser gives up when a table is locked, and works again afterwards', async () => {
		const other = await createConnection(mysqlConnectionOptions(process.env.MYSQL_URI!))
		await other.query('LOCK TABLES insis_courses WRITE')

		const started = Date.now()
		// Not `rejects`, so a missing limit fails here instead of at the timeout of the test.
		const outcome = await Promise.race([
			CourseService.getCoursesWithRelations({}).then(
				() => 'answered',
				() => 'failed'
			),
			new Promise(resolve => setTimeout(resolve, BROWSER_LIMIT_MS, 'still waiting'))
		])
		await other.end()

		expect(outcome).toBe('failed')
		expect(Date.now() - started).toBeLessThan(BROWSER_LIMIT_MS)
		expect(await CourseService.getCoursesWithRelations({})).toEqual({ courses: [], total: 0 })
	})
})

describe('a failed query', () => {
	// The driver words the loss differently depending on whether it hears of it before or while it sends the query.
	it.each([
		['while it is sent', 0],
		['before it is sent', 200]
	])('keeps its own error when the connection is lost %s', async (_when, pause) => {
		const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined)
		const error: unknown = await mysql
			.connection()
			.execute(async db => {
				const { rows } = await sql<{ id: number }>`SELECT CONNECTION_ID() AS id`.execute(db)
				await sql`KILL CONNECTION ${sql.lit(rows[0].id)}`.execute(mysql)
				await new Promise(resolve => setTimeout(resolve, pause))
				await sql`SELECT 1`.execute(db)
			})
			.catch((thrown: unknown) => thrown)

		// `fatal` is how the driver marks an error that ended the connection; an error of our own code does not have it.
		expect(error).toMatchObject({ fatal: true })
		const [fields, message] = logged.mock.calls[0] as unknown as [{ err: unknown }, string]
		expect(message).toBe('db.query_error')
		expect(fields.err).toBe(error)
	})

	it('is logged whatever its text contains', async () => {
		const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined)
		await expect(sql`SELECT idx_missing FROM insis_courses`.execute(mysql)).rejects.toMatchObject({ code: 'ER_BAD_FIELD_ERROR' })
		expect(logged).toHaveBeenCalledOnce()
	})
})

describe('the migration of a second api process', () => {
	it('waits for the first one longer than a search may take', async () => {
		const other = await createConnection(mysqlConnectionOptions(process.env.MYSQL_URI!))
		const migrations = connectForMigrations()
		try {
			await other.query("SELECT GET_LOCK('wait-for-me', 1)")
			setTimeout(() => void other.query("SELECT RELEASE_LOCK('wait-for-me')"), 7000)
			const { rows } = await sql<{ taken: number }>`SELECT GET_LOCK('wait-for-me', 60) AS taken`.execute(migrations)
			expect(rows[0].taken).toBe(1)
		} finally {
			await migrations.destroy()
			await other.end()
		}
	})
})
