import type { InSISSemester } from '@kreditozrouti/types'
import { getUpcomingPeriod } from './period.js'

const DAY_MS = 24 * 60 * 60 * 1000

/** Days before a registration opens when daily scraping starts, and days after it closes when it stops. */
export const REGISTRATION_SCRAPE_MARGIN_DAYS = 14

/** Months scraped when the stored calendar says nothing about the current registration. */
const FALLBACK_REGISTRATION_MONTHS = [1, 2, 6, 7, 8, 9]

/** "Registrace", optionally naming another period: "Registrace (LS 2026/2027)". "Registrace specializací" is a different event. */
const REGISTRATION_TITLE = /^Registrace(?:\s*\((ZS|LS)\s+(\d{4})\/\d{4}[^)]*\))?$/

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
 * The periods to scrape in full on `now`: those whose course registration opens within the next two weeks, is open, or
 * closed less than two weeks ago. Empty between registrations.
 *
 * A calendar also lists registrations of the following period, named in brackets in the title, so the title wins over
 * the period of the calendar. Without any registration that is current or still ahead, the calendar is missing or
 * stale, and the usual registration months are used instead.
 */
export function getRegistrationScrapePeriods(events: readonly CalendarEvent[], now: Date = new Date()): RegistrationPeriod[] {
	const margin = REGISTRATION_SCRAPE_MARGIN_DAYS * DAY_MS
	const open = new Map<string, RegistrationPeriod>()
	let calendarIsCurrent = false

	for (const event of events) {
		const match = REGISTRATION_TITLE.exec(event.title.trim())
		if (!match || !event.starts_at || !event.ends_at) continue

		const semester = (match[1] as InSISSemester | undefined) ?? event.semester
		const year = match[2] ? Number(match[2]) : event.year
		if (!semester) continue

		const closes = event.ends_at.getTime() + margin
		if (closes < now.getTime()) continue
		calendarIsCurrent = true

		if (event.starts_at.getTime() - margin <= now.getTime()) open.set(`${semester}${year}`, { semester, year })
	}

	if (calendarIsCurrent) return [...open.values()]
	return FALLBACK_REGISTRATION_MONTHS.includes(now.getMonth() + 1) ? [getUpcomingPeriod(now)] : []
}
