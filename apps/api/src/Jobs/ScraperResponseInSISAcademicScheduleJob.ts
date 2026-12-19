import type { ScraperInSISAcademicScheduleResponseJob } from '@kreditozrouti/types'
import { mysql } from '@api/clients'
import LoggerJobContext from '@api/Context/LoggerJobContext'
import { AcademicPeriodTable, AcademicScheduleEventTable, NewAcademicPeriod, NewAcademicScheduleEvent } from '@api/Database/types'
import { insertFacultiesBatch } from '@api/Jobs/helpers'

export default async function ScraperResponseInSISAcademicScheduleJob(data: ScraperInSISAcademicScheduleResponseJob): Promise<void> {
	const { schedule } = data

	LoggerJobContext.add({
		insis_period_id: schedule.insis_period_id,
		faculty_ident: schedule.faculty_ident,
		events_count: schedule.events.length
	})

	await insertFacultiesBatch(mysql, [schedule.faculty_ident])

	const now = new Date().toISOString().slice(0, 19).replace('T', ' ')

	const periodPayload: NewAcademicPeriod = {
		insis_period_id: schedule.insis_period_id,
		faculty_id: schedule.faculty_ident,
		semester: schedule.semester,
		year: schedule.year,
		level: schedule.level,
		starts_at: schedule.starts_at,
		ends_at: schedule.ends_at,
		last_scraped_at: now
	}

	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	const { insis_period_id, faculty_id: _faculty_id, ...updatePayload } = periodPayload

	await mysql.insertInto(AcademicPeriodTable._table).values(periodPayload).onDuplicateKeyUpdate(updatePayload).execute()

	const period = await mysql
		.selectFrom(AcademicPeriodTable._table)
		.select('id')
		.where('insis_period_id', '=', schedule.insis_period_id)
		.executeTakeFirstOrThrow()

	// The daily scrape window is read from these events, so a page that lost them must not erase them.
	if (schedule.events.length === 0) {
		LoggerJobContext.add({ warning: 'Calendar without events, stored events kept' })
		return
	}

	await mysql.transaction().execute(async trx => {
		await trx.deleteFrom(AcademicScheduleEventTable._table).where('period_id', '=', period.id).execute()

		const eventRows: NewAcademicScheduleEvent[] = schedule.events.map(event => ({
			period_id: period.id,
			title: event.title,
			starts_at: event.starts_at,
			ends_at: event.ends_at
		}))

		await trx.insertInto(AcademicScheduleEventTable._table).values(eventRows).execute()
	})
}
