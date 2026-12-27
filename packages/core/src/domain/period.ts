import type { AcademicSemester, InSISSemester } from '@kreditozrouti/types'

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

/** Days from the first Monday of teaching to its last Friday: thirteen weeks. */
const TEACHING_DAYS = 88

/** Teaching can start a week earlier or end a week later than the usual weeks, so dates this close still count. */
const TEACHING_MARGIN_DAYS = 7

/** The semester a date falls in: winter from August to January, summer from February to July. */
export function semesterOfDate(date: Date): AcademicSemester {
	const month = date.getMonth() + 1
	const year = date.getFullYear()
	if (month >= 8) return { semester: 'ZS', year }
	return month === 1 ? { semester: 'ZS', year: year - 1 } : { semester: 'LS', year: year - 1 }
}

/**
 * Usual teaching weeks: thirteen weeks from the third Monday of September or February. The dean can move them, so
 * people can correct them where the dates matter.
 */
export function getTeachingWeeks({ semester, year }: AcademicSemester): { start: Date; end: Date } {
	const firstOfMonth = semester === 'ZS' ? new Date(year, 8, 1) : new Date(year + 1, 1, 1)
	const start = new Date(firstOfMonth)
	start.setDate(1 + ((8 - firstOfMonth.getDay()) % 7) + 14)
	const end = new Date(start)
	end.setDate(start.getDate() + TEACHING_DAYS)
	return { start, end }
}

/** True when weekly classes of the semester are taught around the date. */
export function isTeachingDate(date: Date, semester: AcademicSemester): boolean {
	const { start, end } = getTeachingWeeks(semester)
	const from = new Date(start)
	from.setDate(start.getDate() - TEACHING_MARGIN_DAYS)
	const to = new Date(end)
	to.setDate(end.getDate() + TEACHING_MARGIN_DAYS)
	return date >= from && date <= to
}
