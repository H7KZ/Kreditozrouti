import { Kysely } from 'kysely'
import { StudyPlanCourseIdentTable } from '@api/Database/types'
import { createIndexSafe, dropIndexSafe } from './utils'

const INDEX = 'idx_plan_course_idents_course_ident'

/** Every scraped course asks which plans list its code, which read the whole table. */
export async function up(db: Kysely<any>): Promise<void> {
	await createIndexSafe(db, INDEX, StudyPlanCourseIdentTable._table, ['course_ident'])
}

export async function down(db: Kysely<any>): Promise<void> {
	await dropIndexSafe(db, INDEX, StudyPlanCourseIdentTable._table)
}
