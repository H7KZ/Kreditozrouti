import type { InSISSemester } from '@kreditozrouti/types'
import { getUpcomingPeriod } from './period.js'

const DAY_MS = 24 * 60 * 60 * 1000

/** Days before a registration opens when daily scraping starts, and days after it closes when it stops. */
export const REGISTRATION_SCRAPE_MARGIN_DAYS = 14

/**
 * Days before a round of enrolment when daily scraping starts. Longer than the breaks between the rounds and the week of
 * changes, so a semester is scraped without a gap until nobody can change their courses any more.
 */
const ENROLMENT_SCRAPE_LEAD_DAYS = 7

/** Months scraped when the stored calendar says nothing about the current registration. */
const FALLBACK_REGISTRATION_MONTHS = [1, 2, 6, 7, 8, 9]

/**
 * Events in which students choose courses, optionally naming another period: "Registrace (LS 2026/2027)", "Zápis - 2. kolo",
 * "Změny v zápisech". "Registrace specializací" is a different event.
 */
const CHOICE_OF_COURSES_TITLE = /^(Registrace|Zápis - \d+\. kolo|Změny v zápisech)(?:\s*\((ZS|LS)\s+(\d{4})\/\d{4}[^)]*\))?$/

/** An InSIS teaching period. `year` is the first calendar year of the academic year. */
export interface RegistrationPeriod {
	semester: InSISSemester
	year: number
}

/** An academic calendar event together with the period whose calendar lists it. */
export interface CalendarEvent {
	title: string
	semester: InSISSemester | null
	year: number
	starts_at: Date | null
	ends_at: Date | null
}

/**
 * The periods to scrape in full on `now`: from two weeks before their course registration opens until two weeks after it
 * closes, and on until the last round of enrolment and the changes after it are over. Empty between registrations.
 *
 * A calendar also lists registrations of the following period, named in brackets in the title, so the title wins over
 * the period of the calendar. Without any registration that is current or still ahead, the calendar is missing or
 * stale, and the usual registration months are used instead.
 */
export function getRegistrationScrapePeriods(events: readonly CalendarEvent[], now: Date = new Date()): RegistrationPeriod[] {
	const open = new Map<string, RegistrationPeriod>()
	let calendarIsCurrent = false

	for (const event of events) {
		const match = CHOICE_OF_COURSES_TITLE.exec(event.title.trim())
		if (!match || !event.starts_at || !event.ends_at) continue

		const semester = (match[2] as InSISSemester | undefined) ?? event.semester
		const year = match[3] ? Number(match[3]) : event.year
		if (!semester) continue

		const isRegistration = match[1] === 'Registrace'
		const lead = (isRegistration ? REGISTRATION_SCRAPE_MARGIN_DAYS : ENROLMENT_SCRAPE_LEAD_DAYS) * DAY_MS
		const closes = event.ends_at.getTime() + (isRegistration ? REGISTRATION_SCRAPE_MARGIN_DAYS * DAY_MS : 0)
		if (closes < now.getTime()) continue
		calendarIsCurrent = true

		if (event.starts_at.getTime() - lead <= now.getTime()) open.set(`${semester}${year}`, { semester, year })
	}

	if (calendarIsCurrent) return [...open.values()]
	return FALLBACK_REGISTRATION_MONTHS.includes(now.getMonth() + 1) ? [getUpcomingPeriod(now)] : []
}
