import type { CalendarEvent } from '@kreditozrouti/core/domain'
import { getRegistrationScrapePeriods } from '@kreditozrouti/core/domain'
import { describe, expect, it } from 'vitest'

const event = (title: string, from: string, to: string, semester: 'ZS' | 'LS' | null = 'ZS', year = 2026): CalendarEvent => ({
	title,
	semester,
	year,
	starts_at: new Date(from),
	ends_at: new Date(to)
})

const calendar = [
	event('Registrace', '2026-06-15T12:00', '2026-08-30T23:59'),
	// The winter calendar announces the summer registration, and the summer calendar lists it as its own
	event('Registrace (LS 2026/2027)', '2027-01-04T12:00', '2027-01-26T23:59'),
	event('Registrace', '2027-01-04T12:00', '2027-01-26T23:59', 'LS'),
	event('Registrace (ZS 2027/2028 - doktorská studia)', '2027-06-14T08:00', '2027-08-29T23:59', 'LS')
]

const at = (date: string) => getRegistrationScrapePeriods(calendar, new Date(date))

describe('getRegistrationScrapePeriods', () => {
	it('opens two weeks before the registration starts', () => {
		expect(at('2026-12-21T11:00')).toEqual([])
		expect(at('2026-12-21T13:00')).toEqual([{ semester: 'LS', year: 2026 }])
	})

	it('closes two weeks after the registration ends', () => {
		expect(at('2027-02-09T20:00')).toEqual([{ semester: 'LS', year: 2026 }])
		expect(at('2027-02-10T01:00')).toEqual([])
	})

	it('stays open through the rounds of enrolment and the changes after them, also when the next registration is known', () => {
		const enrolment = [
			...calendar,
			event('Zápis - 1. kolo', '2027-02-02T09:00', '2027-02-03T23:59', 'LS'),
			event('Zápis - 2. kolo (LS 2026/2027)', '2027-02-05T09:00', '2027-02-06T23:59'),
			event('Zápis - 3. kolo', '2027-02-09T09:00', '2027-02-10T23:59', 'LS'),
			event('Změny v zápisech', '2027-02-15T09:00', '2027-02-26T23:59', 'LS')
		]
		for (const day of ['2027-02-09', '2027-02-10', '2027-02-12', '2027-02-14', '2027-02-26'])
			expect(getRegistrationScrapePeriods(enrolment, new Date(`${day}T12:00`)), day).toEqual([{ semester: 'LS', year: 2026 }])
		expect(getRegistrationScrapePeriods(enrolment, new Date('2027-02-27T12:00'))).toEqual([])
	})

	it('takes the period named in the title over the period of the calendar', () => {
		expect(at('2027-06-01T09:00')).toEqual([{ semester: 'ZS', year: 2027 }])
	})

	it('stays closed between registrations', () => {
		expect(at('2026-11-10T12:00')).toEqual([])
	})

	it('ignores other events and events without dates', () => {
		const other = [
			...calendar,
			event('Registrace specializací', '2026-11-01T08:00', '2026-12-30T23:59'),
			event('Zápis do studia', '2026-11-01T08:00', '2026-12-30T23:59'),
			{ ...event('Registrace', '2026-11-01T08:00', '2026-12-30T23:59'), starts_at: null }
		]
		expect(getRegistrationScrapePeriods(other, new Date('2026-11-10T12:00'))).toEqual([])
	})

	it('falls back to the usual months when the calendar is missing or stale', () => {
		const stale = [event('Registrace', '2025-06-15T12:00', '2025-08-30T23:59', 'ZS', 2025)]
		for (const events of [[], stale]) {
			expect(getRegistrationScrapePeriods(events, new Date('2027-01-10T12:00'))).toEqual([{ semester: 'LS', year: 2026 }])
			expect(getRegistrationScrapePeriods(events, new Date('2026-07-10T12:00'))).toEqual([{ semester: 'ZS', year: 2026 }])
			expect(getRegistrationScrapePeriods(events, new Date('2026-11-10T12:00'))).toEqual([])
		}
	})
})
