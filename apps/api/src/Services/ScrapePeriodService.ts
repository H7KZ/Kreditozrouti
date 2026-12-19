import type { RegistrationPeriod } from '@kreditozrouti/core/domain'
import { getRegistrationScrapePeriods, getUpcomingPeriod } from '@kreditozrouti/core/domain'
import { mysql } from '@api/clients'
import { AcademicPeriodTable, AcademicScheduleEventTable, StudyPlanTable } from '@api/Database/types'

/** Decides which InSIS periods to scrape from the registration dates in the stored academic calendar. */
export default class ScrapePeriodService {
	/**
	 * Periods whose registration is near, or an empty list between registrations.
	 *
	 * Only calendars of faculties that have study plans count: the University of the Third Age registers weeks earlier
	 * and would stretch the window for courses nobody plans here.
	 */
	static async getOpenPeriods(now: Date = new Date()): Promise<RegistrationPeriod[]> {
		const events = await mysql
			.selectFrom(`${AcademicScheduleEventTable._table} as e`)
			.innerJoin(`${AcademicPeriodTable._table} as p`, 'p.id', 'e.period_id')
			.select(['e.title', 'e.starts_at', 'e.ends_at', 'p.semester', 'p.year'])
			.where('e.title', 'like', 'Registrace%')
			.where('p.faculty_id', 'in', eb => eb.selectFrom(`${StudyPlanTable._table} as sp`).select('sp.faculty_id').where('sp.faculty_id', 'is not', null))
			.execute()

		return getRegistrationScrapePeriods(events, now)
	}

	/** Periods whose courses should exist in the database: the open ones, otherwise the one students plan for. */
	static async getExpectedPeriods(now: Date = new Date()): Promise<RegistrationPeriod[]> {
		const open = await this.getOpenPeriods(now)
		return open.length > 0 ? open : [getUpcomingPeriod(now)]
	}
}
