import { Kysely } from 'kysely'
import { CourseUnitTable } from '@api/Database/types'
import { addColumnSafe } from './utils'

/** Whether InSIS lists exceptions to the times of a class. Rows scraped before say no until the course is scraped again. */
export async function up(db: Kysely<any>): Promise<void> {
	await addColumnSafe(db, CourseUnitTable._table, 'has_exceptions', 'boolean NOT NULL DEFAULT false')
}

export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.alterTable(CourseUnitTable._table).dropColumn('has_exceptions').execute()
}
