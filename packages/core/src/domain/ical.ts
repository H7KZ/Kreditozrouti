import type { ICalConfig, ICalUnit } from '@kreditozrouti/types'
import { DAY_ICAL_MAP } from './constants.js'
import { compareDateStrings, parseDateString, weekParity } from './day.js'

/** Range of the weekly classes and the name a calendar app shows. */
export interface ICalOptions {
	/** First day of teaching, `YYYY-MM-DD`. */
	semesterStart: string
	/** Last day of teaching, `YYYY-MM-DD`, still included. */
	semesterEnd: string
	name?: string
}

const TIME_ZONE = 'Europe/Prague'

/**
 * Without a time zone a calendar app reads the hours in the zone of the device, and a class would move for a student
 * abroad and across the clock change.
 */
const TIME_ZONE_BLOCK = [
	'BEGIN:VTIMEZONE',
	`TZID:${TIME_ZONE}`,
	'BEGIN:DAYLIGHT',
	'TZOFFSETFROM:+0100',
	'TZOFFSETTO:+0200',
	'TZNAME:CEST',
	'DTSTART:19700329T020000',
	'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
	'END:DAYLIGHT',
	'BEGIN:STANDARD',
	'TZOFFSETFROM:+0200',
	'TZOFFSETTO:+0100',
	'TZNAME:CET',
	'DTSTART:19701025T030000',
	'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
	'END:STANDARD',
	'END:VTIMEZONE'
]

const pad = (n: number) => String(n).padStart(2, '0')

function toDateStamp(date: Date): string {
	return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
}

function toDateTime(date: Date, minutes: number): string {
	return `${toDateStamp(date)}T${pad(Math.floor(minutes / 60))}${pad(minutes % 60)}00`
}

/** Longest text of an event. Every class writes its own copy, also of a calendar that was stored before texts had a limit. */
const MAX_TEXT = 2000

const shorten = (text: string) => text.slice(0, MAX_TEXT)

/** Texts come from the student, so no line break of any kind may start a new property. */
function escapeText(text: string): string {
	return text
		.replace(/\r\n|[\r\n\u0085\u2028\u2029]/g, '\n')
		.replace(/(?![\n\t])\p{Cc}/gu, '')
		.replace(/\\/g, '\\\\')
		.replace(/,/g, String.raw`\,`)
		.replace(/;/g, String.raw`\;`)
		.replace(/\n/g, String.raw`\n`)
}

function utf8Length(codePoint: number): number {
	if (codePoint < 0x80) return 1
	if (codePoint < 0x800) return 2
	return codePoint < 0x10000 ? 3 : 4
}

/** Folds a line to 75 octets as RFC 5545 asks, without splitting a character. */
function fold(line: string): string {
	const lines: string[] = []
	let current = ''
	let size = 0
	for (const char of line) {
		const bytes = utf8Length(char.codePointAt(0)!)
		if (size + bytes > 75) {
			lines.push(current)
			current = ' '
			size = 1
		}
		current += char
		size += bytes
	}
	return [...lines, current].join('\r\n')
}

function parseIsoDate(iso: string): Date {
	const [year = 0, month = 1, day = 1] = iso.slice(0, 10).split('-').map(Number)
	return new Date(year, month - 1, day)
}

/** First day on or after `from` that is the wanted weekday and, for a fortnightly class, in the right week. */
function firstMeeting(from: Date, unit: ICalUnit, jsDay: number): Date {
	const date = new Date(from)
	date.setDate(date.getDate() + ((jsDay - date.getDay() + 7) % 7))
	if (unit.weeks && weekParity(date) !== unit.weeks) date.setDate(date.getDate() + 7)
	return date
}

/** A meeting whose day and hours are known, so it can stand in a calendar. */
type TimedUnit = ICalUnit & { timeFrom: number; timeTo: number }

/** Whether a calendar can hold the class. InSIS lists a few without a time or a day. */
export function hasCalendarTime<T extends Pick<ICalUnit, 'day' | 'date' | 'timeFrom' | 'timeTo'>>(unit: T): unit is T & { timeFrom: number; timeTo: number } {
	return unit.timeFrom != null && unit.timeTo != null && !!(unit.date ?? unit.day)
}

/**
 * Names each event by the course, the kind of class and its order, so that a file made later replaces the events of the
 * earlier one. The ids of InSIS would not do: a changed course gets new ones, and every class would be there twice.
 */
function nameEvents(units: readonly TimedUnit[]): Map<TimedUnit, string> {
	const names = new Map<TimedUnit, string>()
	const counts = new Map<string, number>()
	const weekday = (unit: TimedUnit) => (unit.day ? DAY_ICAL_MAP[unit.day].jsDay : 0)
	const inOrder = [...units].sort(
		(a, b) =>
			Number(!!a.date) - Number(!!b.date) ||
			(a.date && b.date ? compareDateStrings(a.date, b.date) : weekday(a) - weekday(b)) ||
			a.timeFrom - b.timeFrom ||
			a.slotId - b.slotId
	)
	for (const unit of inOrder) {
		const name = `course-${unit.courseId}-${unit.unitType}`
		const count = (counts.get(name) ?? 0) + 1
		counts.set(name, count)
		names.set(unit, `${name}-${count}@kreditozrouti.cz`)
	}
	return names
}

/**
 * Calendar file of a timetable: a weekly or fortnightly repeating event for each weekly class and a single event for
 * each date of the others. Classes without a time are left out.
 */
export function generateIcal(units: readonly ICalUnit[], configs: readonly ICalConfig[], { semesterStart, semesterEnd, name }: ICalOptions): string {
	const bySlot = new Map(configs.map(config => [config.slotId, config]))
	const start = parseIsoDate(semesterStart)
	const end = parseIsoDate(semesterEnd)
	const stamp = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')

	const lines = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//kreditozrouti.cz//Kreditozrouti//CS',
		'CALSCALE:GREGORIAN',
		'METHOD:PUBLISH',
		...(name ? [`X-WR-CALNAME:${escapeText(shorten(name))}`] : []),
		`X-WR-TIMEZONE:${TIME_ZONE}`,
		...TIME_ZONE_BLOCK
	]

	const timed = units.filter(hasCalendarTime)
	const names = nameEvents(timed)
	for (const unit of timed) {
		const weekday = unit.date ? undefined : unit.day && DAY_ICAL_MAP[unit.day]
		const date = weekday ? firstMeeting(start, unit, weekday.jsDay) : unit.date ? parseDateString(unit.date) : null
		if (!date || (weekday && date > end)) continue

		const config = bySlot.get(unit.slotId)
		const location = shorten(config?.location ?? unit.location ?? '')
		const description = shorten(config?.description ?? [unit.courseIdent, unit.lecturer].filter(Boolean).join(' · '))
		// Every class of the day starts before 22:00 UTC in either half of the year, so this includes the last day.
		const repeat = weekday && `RRULE:FREQ=WEEKLY${unit.weeks ? ';INTERVAL=2' : ''};BYDAY=${weekday.byday};UNTIL=${toDateStamp(end)}T215959Z`

		lines.push(
			'BEGIN:VEVENT',
			`UID:${names.get(unit)}`,
			`DTSTAMP:${stamp}`,
			`SUMMARY:${escapeText(shorten(config?.title ?? `${unit.courseIdent} ${unit.courseTitle}`))}`,
			`DTSTART;TZID=${TIME_ZONE}:${toDateTime(date, unit.timeFrom)}`,
			`DTEND;TZID=${TIME_ZONE}:${toDateTime(date, unit.timeTo)}`,
			...(repeat ? [repeat] : []),
			...(location ? [`LOCATION:${escapeText(location)}`] : []),
			`DESCRIPTION:${escapeText(`${description}\n\nkreditozrouti.cz`)}`,
			'END:VEVENT'
		)
	}

	return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}
