import type { InSISSemester } from '@kreditozrouti/types'

/**
 * The semester students plan for on `date`: winter (ZS) from June to November, summer (LS) from December to May.
 * `year` is the first calendar year of the academic year, so January 2027 gives LS 2026.
 */
export function getUpcomingPeriod(date: Date = new Date()): { semester: InSISSemester; year: number } {
	const month = date.getMonth() + 1
	const year = date.getFullYear()

	if ([6, 7, 8, 9, 10, 11].includes(month)) return { semester: 'ZS', year }
	if (month === 12) return { semester: 'LS', year }
	return { semester: 'LS', year: year - 1 }
}

/** The upcoming period and the ones before it, newest first: two per academic year, `yearsBack` years. */
export function getPeriodsForLastYears(
	yearsBack = 4,
	date: Date = new Date()
): {
	semester: InSISSemester
	year: number
}[] {
	const upcomingPeriod = getUpcomingPeriod(date)
	const periods: { semester: InSISSemester; year: number }[] = []
	let currentYear = upcomingPeriod.year
	let currentSemester = upcomingPeriod.semester
	const totalPeriods = yearsBack * 2

	for (let i = 0; i < totalPeriods; i++) {
		periods.push({ semester: currentSemester, year: currentYear })
		// LS is the second half of its academic year, so the year changes only when stepping back from ZS.
		if (currentSemester === 'LS') {
			currentSemester = 'ZS'
		} else {
			currentSemester = 'LS'
			currentYear--
		}
	}

	return periods
}
