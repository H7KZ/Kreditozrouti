import type { Kysely } from 'kysely'
import { StudyPlanTable } from '@api/Database/types'
import { createUniqueIndexSafe, dropIndexSafe } from './utils'

const NARROW_INDEX = 'idx_plans_unique_ident_faculty_semester_year'
const WIDE_INDEX = 'idx_plans_unique_ident_faculty_period_mode'

/**
 * Full-time and part-time plans of one program share the ident, so under the narrow key each scrape overwrote one
 * with the other.
 */
// migration-lint: allow-destructive dropping the narrower key only loosens a constraint; the previous release upserts the same columns and finds its row by the mode too
export async function up(db: Kysely<any>): Promise<void> {
	// The wide key comes first, so plans are never without one.
	await createUniqueIndexSafe(db, WIDE_INDEX, StudyPlanTable._table, ['ident', 'faculty_id', 'semester', 'year', 'mode_of_study'])
	await dropIndexSafe(db, NARROW_INDEX, StudyPlanTable._table)
}

/** Fails while a program is stored in two modes of study, because the narrow key has no room for both. */
export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.createIndex(NARROW_INDEX).unique().on(StudyPlanTable._table).columns(['ident', 'faculty_id', 'semester', 'year']).execute()
	await dropIndexSafe(db, WIDE_INDEX, StudyPlanTable._table)
}
