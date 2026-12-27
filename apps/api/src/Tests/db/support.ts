import { readdirSync } from 'node:fs'
import path from 'node:path'
import type { Migration } from 'kysely/migration'
import { Kysely } from 'kysely'
import { mysql } from '@api/clients'
import { createMigrator } from '@api/Database/rollbackSafeMigrations'

/** The migrations of this release by name. The api loads them from its build, which a test of the sources cannot. */
export async function migrationFiles(): Promise<Record<string, Migration>> {
	const names = readdirSync(path.join(import.meta.dirname, '../../Database/migrations'))
		.filter(file => /^\d+_.+\.ts$/.test(file))
		.map(file => file.slice(0, -'.ts'.length))
	return Object.fromEntries(await Promise.all(names.map(async name => [name, (await import(`../../Database/migrations/${name}.ts`)) as Migration])))
}

/** Migrates the database of this test file, or only up to the named migration. */
export async function migrate(upTo?: string, db: Kysely<any> = mysql): Promise<string[]> {
	const files = await migrationFiles()
	const migrator = await createMigrator(db, { getMigrations: () => Promise.resolve(files) })
	const { results, error } = upTo ? await migrator.migrateTo(upTo) : await migrator.migrateToLatest()
	if (error) throw new Error('Migration failed', { cause: error })
	return (results ?? []).map(result => result.migrationName)
}
