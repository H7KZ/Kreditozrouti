import { DatabaseSync } from 'node:sqlite'
import type { Migration } from 'kysely/migration'
import type { SQLInputValue } from 'node:sqlite'
import { Kysely, SqliteDialect } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { createMigrator } from '@api/Database/rollbackSafeMigrations'

function createDatabase() {
	const sqlite = new DatabaseSync(':memory:')
	return new Kysely<unknown>({
		dialect: new SqliteDialect({
			database: {
				close: () => sqlite.close(),
				prepare: query => {
					const statement = sqlite.prepare(query)
					const bind = (parameters: readonly unknown[]) => parameters as SQLInputValue[]
					return {
						reader: statement.columns().length > 0,
						all: parameters => statement.all(...bind(parameters)),
						run: parameters => statement.run(...bind(parameters)),
						iterate: parameters => statement.iterate(...bind(parameters))
					}
				}
			}
		})
	})
}

/** Starts a release that ships the named migrations and returns the ones it ran. */
async function start(db: Kysely<unknown>, names: string[]) {
	const ran: string[] = []
	const migrations: Record<string, Migration> = Object.fromEntries(
		names.map(name => [
			name,
			{
				up: () => {
					ran.push(name)
					return Promise.resolve()
				}
			}
		])
	)
	const migrator = await createMigrator(db, { getMigrations: () => Promise.resolve(migrations) })
	const { error } = await migrator.migrateToLatest()
	expect(error).toBeUndefined()
	return ran
}

describe('migrations after a rollback', () => {
	it('let the older release start, and the newer one again without repeating anything', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => undefined)
		const db = createDatabase()
		expect(await start(db, ['1'])).toEqual(['1'])
		expect(await start(db, ['1', '2'])).toEqual(['2'])
		expect(await start(db, ['1'])).toEqual([])
		expect(await start(db, ['1', '2', '3'])).toEqual(['3'])
		await db.destroy()
	})

	it('run a fix that is dated before a migration of the newer release', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => undefined)
		const db = createDatabase()
		await start(db, ['1', '3'])
		expect(await start(db, ['1', '2'])).toEqual(['2'])
		expect(await start(db, ['1', '2', '3', '4'])).toEqual(['4'])
		await db.destroy()
	})
})
