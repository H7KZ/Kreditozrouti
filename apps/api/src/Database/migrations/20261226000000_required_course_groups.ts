import { Kysely, sql } from 'kysely'
import { CourseTable } from '@api/Database/types'
import { prerequisiteColumns } from '@api/Services/prerequisiteColumns'
import { addColumnSafe } from './utils'

/**
 * Adds the groups of courses of which one each is required, and reads the stored prerequisite texts again: a page that InSIS
 * does not change is never saved again, so its row would keep what an older parser made of it.
 */
export async function up(db: Kysely<any>): Promise<void> {
	await addColumnSafe(db, CourseTable._table, 'required_course_groups', 'JSON NULL')

	const courses = await db
		.selectFrom(CourseTable._table)
		.select(['id', 'prerequisites', 'recommended_programmes', ...columnNames])
		.where(eb => eb.or([eb('prerequisites', 'is not', null), eb('recommended_programmes', 'is not', null)]))
		.execute()

	for (const course of courses) {
		const columns = prerequisiteColumns(course.prerequisites, course.recommended_programmes)
		if (columnNames.every(name => asJson(course[name]) === columns[name])) continue
		await db
			.updateTable(CourseTable._table)
			// The page shows this time as the age of the data, and nothing was fetched here.
			.set({ ...columns, updated_at: sql`updated_at` })
			.where('id', '=', course.id)
			.execute()
	}
}

export async function down(db: Kysely<any>): Promise<void> {
	await db.schema.alterTable(CourseTable._table).dropColumn('required_course_groups').execute()
}

const columnNames = [
	'blocked_by_course_idents',
	'excluded_after_course_idents',
	'concurrent_exclusion_idents',
	'recommended_before_course_idents',
	'required_course_groups'
] as const

/** The driver returns a JSON column parsed. */
function asJson(value: unknown): string | null {
	return value === null || value === undefined ? null : JSON.stringify(value)
}
