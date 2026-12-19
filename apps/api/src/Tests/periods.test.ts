import { getPeriodsForLastYears } from '@kreditozrouti/core/domain'
import { describe, expect, it } from 'vitest'

const periods = (years: number, date: string) => getPeriodsForLastYears(years, new Date(date)).map(p => `${p.semester} ${p.year}`)

describe('getPeriodsForLastYears', () => {
	it('lists the winter of the same academic year right after the summer', () => {
		expect(periods(2, '2026-12-19T12:00')).toEqual(['LS 2026', 'ZS 2026', 'LS 2025', 'ZS 2025'])
		expect(periods(1, '2027-01-10T12:00')).toEqual(['LS 2026', 'ZS 2026'])
	})

	it('never lists a semester after the upcoming one', () => {
		expect(periods(2, '2026-06-15T12:00')).toEqual(['ZS 2026', 'LS 2025', 'ZS 2025', 'LS 2024'])
	})
})
