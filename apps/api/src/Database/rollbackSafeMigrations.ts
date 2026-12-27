import type { Kysely } from 'kysely'
import type { MigrationProvider } from 'kysely/migration'
import { sql } from 'kysely'
import { DEFAULT_MIGRATION_TABLE, Migrator } from 'kysely/migration'

/**
 * Runs what this database has not seen yet, whatever its date: a fix shipped after a rollback is older than the migrations
 * of the release that was rolled back. Migrations only add, so they reach the same schema in either order.
 */
export async function createMigrator<DB>(db: Kysely<DB>, files: MigrationProvider): Promise<Migrator> {
	return new Migrator({ db, allowUnorderedMigrations: true, provider: await rollbackSafeMigrations(db, files) })
}

/**
 * Lets an older release start on a database a newer one has already migrated.
 *
 * Kysely refuses to run when an executed migration has no file, so without this every rollback past a migration would end
 * in a crash loop. Migrations only expand the schema, so a migration this release does not know is safe to pass over.
 *
 * Reads the executed migrations up front: the migrator asks its provider while it holds the migration lock, where a query
 * on another connection could wait forever.
 */
async function rollbackSafeMigrations<DB>(db: Kysely<DB>, files: MigrationProvider): Promise<MigrationProvider> {
	const migrations = await files.getMigrations()
	const unknown = (await executedNames(db)).filter(name => !(name in migrations))
	if (unknown.length > 0) console.warn(`migrations of a newer release are already applied: ${unknown.join(', ')}`)

	const all = { ...migrations, ...Object.fromEntries(unknown.map(name => [name, { up: () => Promise.resolve() }])) }
	return { getMigrations: () => Promise.resolve(all) }
}

async function executedNames<DB>(db: Kysely<DB>): Promise<string[]> {
	const tables = await db.introspection.getTables({ withInternalKyselyTables: true })
	if (!tables.some(table => table.name === DEFAULT_MIGRATION_TABLE)) return []
	const { rows } = await sql<{ name: string }>`select name from ${sql.table(DEFAULT_MIGRATION_TABLE)}`.execute(db)
	return rows.map(row => row.name)
}
