import type { InSISSemester, StudologStatsDTO } from '@kreditozrouti/types'
import { sql } from 'kysely'
import { mysql, redis } from '@api/clients'
import { CourseTable, StudologRatingTable } from '@api/Database/types'

/** As agreed with Studolog. A rating is refreshed a day earlier, which leaves time to get through all of them. */
const KEEP_DAYS = 7
const REFRESH_AFTER_DAYS = KEEP_DAYS - 1

/** Course codes whose last lookup failed, by the time it did. They wait, so one broken course cannot hold up the rest. */
const FAILED_KEY = 'studolog:failed'
const RETRY_FAILED_AFTER_MS = 6 * 3_600_000

const daysAgo = (days: number) => sql<Date>`CURRENT_TIMESTAMP - INTERVAL ${sql.lit(days)} DAY`

/** Our copy of the Studolog ratings. A row without score and difficulty is a course that has no rating. */
export const StudologRatingStore = {
	/** Ratings by course code. Null is a course without a rating; a missing key was never looked up. */
	async find(idents: string[]): Promise<Map<string, StudologStatsDTO | null>> {
		if (idents.length === 0) return new Map()
		const rows = await mysql
			.selectFrom(StudologRatingTable._table)
			.select(['ident', 'score', 'difficulty'])
			.where('ident', 'in', idents)
			// The job that deletes older ones may not have run.
			.where('checked_at', '>=', daysAgo(KEEP_DAYS))
			.execute()
		return new Map(rows.map(({ ident, score, difficulty }) => [ident, score === null && difficulty === null ? null : { score, difficulty }]))
	},

	/** Whether we have a course with this code. Codes come from the address bar, and Studolog must not be asked about made-up ones. */
	async isCourse(ident: string): Promise<boolean> {
		return (await mysql.selectFrom(CourseTable._table).select('id').where('ident', '=', ident).limit(1).executeTakeFirst()) !== undefined
	},

	async save(ident: string, stats: StudologStatsDTO | null): Promise<void> {
		const values = { score: stats?.score ?? null, difficulty: stats?.difficulty ?? null, checked_at: sql<Date>`CURRENT_TIMESTAMP` }
		await mysql
			.insertInto(StudologRatingTable._table)
			.values({ ident, ...values })
			.onDuplicateKeyUpdate(values)
			.execute()
	},

	async markFailed(ident: string): Promise<void> {
		await redis.zadd(FAILED_KEY, Date.now(), ident)
	},

	/** Removes what we may not keep any longer: ratings of courses outside the refreshed semesters, or after a long outage. */
	async deleteExpired(): Promise<void> {
		await mysql.deleteFrom(StudologRatingTable._table).where('checked_at', '<', daysAgo(KEEP_DAYS)).execute()
	},

	/**
	 * Course codes of the given semesters whose rating is missing or due for a refresh: missing ones first, then the
	 * oldest. Leaves out the ones whose lookup failed in the last hours.
	 */
	async findDue(periods: { semester: InSISSemester; year: number }[], limit: number): Promise<string[]> {
		await redis.zremrangebyscore(FAILED_KEY, 0, Date.now() - RETRY_FAILED_AFTER_MS)
		const failed = await redis.zrange(FAILED_KEY, 0, -1)

		const rows = await mysql
			.selectFrom(`${CourseTable._table} as c`)
			.leftJoin(`${StudologRatingTable._table} as r`, 'r.ident', 'c.ident')
			.select('c.ident')
			.where(eb => eb.or(periods.map(({ semester, year }) => eb.and([eb('c.semester', '=', semester), eb('c.year', '=', year)]))))
			.where(eb => eb.or([eb('r.ident', 'is', null), eb('r.checked_at', '<', daysAgo(REFRESH_AFTER_DAYS))]))
			.$if(failed.length > 0, query => query.where('c.ident', 'not in', failed))
			.groupBy(['c.ident', 'r.checked_at'])
			.orderBy('r.checked_at', 'asc')
			.orderBy('c.ident', 'asc')
			.limit(limit)
			.execute()
		return rows.map(row => row.ident)
	}
}
