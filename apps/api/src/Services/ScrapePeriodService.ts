import type { RegistrationPeriod } from '@kreditozrouti/core/domain'
import { getRegistrationScrapePeriods, getUpcomingPeriod } from '@kreditozrouti/core/domain'
import { mysql } from '@api/clients'
import { AcademicPeriodTable, AcademicScheduleEventTable, CourseTable, StudyPlanTable } from '@api/Database/types'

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
			.where(eb => eb.or(['Registrace%', 'Zápis%', 'Změny v zápisech%'].map(title => eb('e.title', 'like', title))))
			.where('p.faculty_id', 'in', eb => eb.selectFrom(`${StudyPlanTable._table} as sp`).select('sp.faculty_id').where('sp.faculty_id', 'is not', null))
			.execute()

		return getRegistrationScrapePeriods(events, now)
	}

	/** Periods whose courses should exist in the database: the open ones, otherwise the one students plan for. */
	static async getExpectedPeriods(now: Date = new Date()): Promise<RegistrationPeriod[]> {
		const open = await this.getOpenPeriods(now)
		return open.length > 0 ? open : [getUpcomingPeriod(now)]
	}

	/** For every open period, the moment after which half of its courses were scraped; null when it has no courses. */
	static async getOpenPeriodAges(): Promise<(RegistrationPeriod & { medianScrapedAt: Date | null })[]> {
		const periods = await this.getOpenPeriods()
		return Promise.all(
			periods.map(async period => {
				const courses = mysql.selectFrom(CourseTable._table).where('semester', '=', period.semester).where('year', '=', period.year)
				const { count } = await courses.select(eb => eb.fn.countAll<number>().as('count')).executeTakeFirstOrThrow()
				const median = await courses
					.select('last_scraped_at')
					.orderBy('last_scraped_at', 'desc')
					.limit(1)
					.offset(Math.floor(Number(count) / 2))
					.executeTakeFirst()
				return { ...period, medianScrapedAt: median?.last_scraped_at ?? null }
			})
		)
	}
}
