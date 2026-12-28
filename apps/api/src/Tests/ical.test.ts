import type { ICalCreateRequest, ICalCreateResponse, ICalUnit } from '@kreditozrouti/types'
import type { Request, Response } from 'express'
import { generateIcal } from '@kreditozrouti/core/domain'
import { describe, expect, it, vi } from 'vitest'
import ICalCreateController from '@api/Controllers/ICal/ICalCreateController'
import ICalGetController from '@api/Controllers/ICal/ICalGetController'

vi.mock('@api/clients', () => import('./storedRedis'))

const unit = (overrides: Partial<ICalUnit> = {}): ICalUnit => ({
	courseId: 1,
	courseIdent: '4DM201',
	courseTitle: 'Základy demografie',
	courseTitleCs: 'Základy demografie',
	courseTitleEn: 'Elements of Demography',
	unitId: 1,
	unitType: 'lecture',
	slotId: 11,
	day: 'monday',
	timeFrom: 600,
	timeTo: 690,
	...overrides
})

const options = { semesterStart: '2027-02-15', semesterEnd: '2027-05-14' }
const lines = (ics: string) => ics.replace(/\r\n /g, '').split('\r\n')

describe('generateIcal', () => {
	it('writes Prague time, so the hour stays the same across the clock change and abroad', () => {
		const ics = lines(generateIcal([unit()], [], options))
		expect(ics).toContain('DTSTART;TZID=Europe/Prague:20270215T100000')
		expect(ics).toContain('DTEND;TZID=Europe/Prague:20270215T113000')
		expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20270514T215959Z')
		expect(ics).toContain('BEGIN:VTIMEZONE')
	})

	it('stays small for a calendar stored before texts had a limit', () => {
		const text = 'x'.repeat(100_000)
		const units = Array.from({ length: 200 }, () => unit({ courseTitle: text, location: text, lecturer: text }))
		const config = { slotId: 11, title: text, location: text, description: text }

		expect(generateIcal(units, [], options).length).toBeLessThan(2_000_000)
		expect(generateIcal(units, [config], options).length).toBeLessThan(2_000_000)
	})

	it('repeats a fortnightly class every other week, from the first right one', () => {
		// 15 February 2027 is in ISO week 7.
		expect(lines(generateIcal([unit({ weeks: 'even' })], [], options))).toEqual(
			expect.arrayContaining(['DTSTART;TZID=Europe/Prague:20270222T100000', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;UNTIL=20270514T215959Z'])
		)
		expect(lines(generateIcal([unit({ weeks: 'odd' })], [], options))).toContain('DTSTART;TZID=Europe/Prague:20270215T100000')
	})

	it('puts a class on a single date there, also outside the teaching weeks', () => {
		const ics = lines(generateIcal([unit({ day: undefined, date: '01.06.2027' })], [], options))
		expect(ics).toContain('DTSTART;TZID=Europe/Prague:20270601T100000')
		expect(ics.some(line => line.startsWith('RRULE:FREQ=WEEKLY'))).toBe(false)
	})

	it('names an event the same after InSIS gives the course new ids and after another seminar is chosen', () => {
		const uids = (units: ICalUnit[]) => lines(generateIcal(units, [], options)).filter(line => line.startsWith('UID:'))
		const seminar = unit({ unitId: 2, slotId: 12, unitType: 'seminar', day: 'tuesday' })
		const before = uids([unit(), seminar])
		expect(new Set(before).size).toBe(2)
		expect(uids([unit({ unitId: 8, slotId: 80 }), { ...seminar, unitId: 9, slotId: 90, day: 'friday' }])).toEqual(before)
	})

	it('gives every date of a class an event of its own', () => {
		const dates = ['22.02.2027', '15.02.2027'].map((date, index) => unit({ slotId: index, day: undefined, date }))
		const events = generateIcal(dates, [], options).split('BEGIN:VEVENT').slice(1)
		const idOf = (start: string) => /UID:(.*)/.exec(events.find(event => event.includes(start))!)![1].trim()
		expect([idOf('20270215T'), idOf('20270222T')]).toEqual(['course-1-lecture-1@kreditozrouti.cz', 'course-1-lecture-2@kreditozrouti.cz'])
	})

	it('holds a class first taught on the last day, and none that would start after it', () => {
		const lastWeek = { semesterStart: '2027-05-10', semesterEnd: '2027-05-14' }
		const starts = (overrides: Partial<ICalUnit>) => lines(generateIcal([unit(overrides)], [], lastWeek)).filter(line => line.startsWith('DTSTART;'))
		expect(starts({ day: 'friday' })).toEqual(['DTSTART;TZID=Europe/Prague:20270514T100000'])
		expect(starts({ day: 'saturday' })).toEqual([])
		// 14 May 2027 is in ISO week 19.
		expect(starts({ day: 'friday', weeks: 'even' })).toEqual([])
	})

	it('leaves out a class without a time instead of putting it at midnight', () => {
		const ics = generateIcal([unit({ timeFrom: null, timeTo: null }), unit({ slotId: 12, day: undefined })], [], options)
		expect(ics).not.toContain('BEGIN:VEVENT')
	})

	it('names the calendar and takes the texts the student edited', () => {
		const config = { slotId: 11, title: '4DM201, přednáška; A', location: 'RB 211', description: 'první\r\ndruhý' }
		const ics = lines(generateIcal([unit()], [config], { ...options, name: 'Rozvrh, letní semestr' }))
		expect(ics).toContain(String.raw`X-WR-CALNAME:Rozvrh\, letní semestr`)
		expect(ics).toContain(String.raw`SUMMARY:4DM201\, přednáška\; A`)
		expect(ics).toContain(String.raw`DESCRIPTION:první\ndruhý\n\nkreditozrouti.cz`)
	})

	it.each(['\r', '\n', '\r\n', '\u2028', '\u0085'])('does not let a text start a new property after %j', lineBreak => {
		const ics = generateIcal([unit({ location: `NB 1${lineBreak}ATTACH:https://example.org\u0000` })], [], options)
		expect(ics.split(/[\r\n\u0085\u2028\u2029]+/).filter(line => line.startsWith('ATTACH'))).toEqual([])
		expect(lines(ics)).toContain('LOCATION:NB 1\\nATTACH:https://example.org')
	})

	it('keeps lines within 75 octets, does not break a character and ends with a line break', () => {
		const ics = generateIcal([unit({ courseTitle: 'Ř'.repeat(120) })], [], options)
		for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
		expect(ics).not.toContain('�')
		expect(lines(ics)).toContain(`SUMMARY:4DM201 ${'Ř'.repeat(120)}`)
		expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
	})
})

describe('a subscribed calendar', () => {
	async function subscribe(body: ICalCreateRequest): Promise<string[]> {
		const json = vi.fn<(answer: ICalCreateResponse) => void>()
		await ICalCreateController({ body } as Request, { status: () => ({ json }) } as unknown as Response)
		const send = vi.fn<(ics: string) => void>()
		await ICalGetController(
			{ params: json.mock.calls[0][0] } as unknown as Request,
			{ setHeader: vi.fn(), status: () => ({ send }) } as unknown as Response
		)
		return lines(send.mock.calls[0][0])
	}

	it('keeps the date, the odd weeks, the room and the lecturer of the classes', async () => {
		const seen = { location: 'RB 211', lecturer: 'Jan Novák' }
		const inOddWeeks = unit({ ...seen, weeks: 'odd' })
		const onDate = unit({ ...seen, slotId: 12, day: undefined, date: '01.06.2027' })
		const configs = [{ slotId: 99, title: 'other', location: 'other', description: 'other' }]

		const ics = await subscribe({ units: [inOddWeeks, onDate], configs, ...options })
		expect(ics.filter(line => /^(?:DTSTART;|RRULE:FREQ=WEEKLY)/.test(line))).toEqual([
			'DTSTART;TZID=Europe/Prague:20270215T100000',
			'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;UNTIL=20270514T215959Z',
			'DTSTART;TZID=Europe/Prague:20270601T100000'
		])
		expect(ics.filter(line => line === 'LOCATION:RB 211')).toHaveLength(2)
		expect(ics.filter(line => line.startsWith('DESCRIPTION:4DM201 · Jan Novák'))).toHaveLength(2)
	})
})
