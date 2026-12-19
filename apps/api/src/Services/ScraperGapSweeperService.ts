import type { RegistrationPeriod } from '@kreditozrouti/core/domain'
import { mysql } from '@api/clients'
import { CourseTable, StudyPlanCourseIdentTable } from '@api/Database/types'

/** Finds the holes in the course catalog. */
export default class ScraperGapSweeperService {
	/**
	 * Study plan courses with no row for `period`. A row for another period does not count: a course taught in both
	 * semesters has one row in each.
	 *
	 * Courses that are simply not taught in the period are part of the result too. They cost nothing, because the
	 * catalog search only queues courses InSIS lists for the period.
	 */
	static async getMissingIdents(period: RegistrationPeriod): Promise<string[]> {
		const rows = await mysql
			.selectFrom(`${StudyPlanCourseIdentTable._table} as sci`)
			.leftJoin(`${CourseTable._table} as ic`, join =>
				join.onRef('ic.ident', '=', 'sci.course_ident').on('ic.semester', '=', period.semester).on('ic.year', '=', period.year)
			)
			.select('sci.course_ident')
			.where('ic.id', 'is', null)
			.distinct()
			.execute()

		return rows.map(r => r.course_ident)
	}
}
