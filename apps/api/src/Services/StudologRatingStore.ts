import type { InSISSemester, StudologStatsDTO } from '@kreditozrouti/types'
import { sql } from 'kysely'
import { mysql } from '@api/clients'
import { CourseTable, StudologRatingTable } from '@api/Database/types'

/** As agreed with Studolog. A rating is refreshed a day earlier, which leaves time to get through all of them. */
const KEEP_DAYS = 7
const REFRESH_AFTER_DAYS = KEEP_DAYS - 1

const daysAgo = (days: number) => sql<Date>`CURRENT_TIMESTAMP - INTERVAL ${sql.lit(days)} DAY`

/** Our copy of the Studolog ratings. A row without score and difficulty is a course that has no rating. */
export const StudologRatingStore = {
	/** Ratings by course code. Null is a course without a rating; a missing key was never looked up. */
	async find(idents: string[]): Promise<Map<string, StudologStatsDTO | null>> {
		if (idents.length === 0) return new Map()
		const rows = await mysql.selectFrom(StudologRatingTable._table).select(['ident', 'score', 'difficulty']).where('ident', 'in', idents).execute()
		return new Map(rows.map(({ ident, score, difficulty }) => [ident, score === null && difficulty === null ? null : { score, difficulty }]))
	},

	async save(ident: string, stats: StudologStatsDTO | null): Promise<void> {
		const values = { score: stats?.score ?? null, difficulty: stats?.difficulty ?? null, checked_at: sql<Date>`CURRENT_TIMESTAMP` }
		await mysql
			.insertInto(StudologRatingTable._table)
			.values({ ident, ...values })
			.onDuplicateKeyUpdate(values)
			.execute()
	},

	/** Removes what we may not keep any longer: ratings of courses outside the refreshed semesters, or after a long outage. */
	async deleteExpired(): Promise<void> {
		await mysql.deleteFrom(StudologRatingTable._table).where('checked_at', '<', daysAgo(KEEP_DAYS)).execute()
	},

	/** Course codes of the given semesters whose rating is missing or due for a refresh: missing ones first, then the oldest. */
	async findDue(periods: { semester: InSISSemester; year: number }[], limit: number): Promise<string[]> {
		const rows = await mysql
			.selectFrom(`${CourseTable._table} as c`)
			.leftJoin(`${StudologRatingTable._table} as r`, 'r.ident', 'c.ident')
			.select('c.ident')
			.where(eb => eb.or(periods.map(({ semester, year }) => eb.and([eb('c.semester', '=', semester), eb('c.year', '=', year)]))))
			.where(eb => eb.or([eb('r.ident', 'is', null), eb('r.checked_at', '<', daysAgo(REFRESH_AFTER_DAYS))]))
			.groupBy(['c.ident', 'r.checked_at'])
			.orderBy('r.checked_at', 'asc')
			.orderBy('c.ident', 'asc')
			.limit(limit)
			.execute()
		return rows.map(row => row.ident)
	}
}
