import { Kysely, sql } from 'kysely'
import { StudologRatingTable } from '@api/Database/types'

export async function up(db: Kysely<any>): Promise<void> {
	await db.schema
		.createTable(StudologRatingTable._table)
		.ifNotExists()
		.addColumn('ident', 'varchar(32)', col => col.primaryKey())
		.addColumn('score', 'double precision')
		.addColumn('difficulty', 'varchar(64)')
		.addColumn('checked_at', 'datetime', col => col.defaultTo(sql`CURRENT_TIMESTAMP`).notNull())
		.addIndex('idx_studolog_ratings_checked_at', ['checked_at'])
		.execute()
}

export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.dropTable(StudologRatingTable._table).ifExists().execute()
}
