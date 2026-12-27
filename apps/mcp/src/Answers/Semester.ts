import type { AcademicSemester, InSISSemester } from '@kreditozrouti/types'
import { z } from 'zod'
import { getUpcomingPeriod } from '@kreditozrouti/core/domain'

/** Parameters of every tool that works within one semester. */
export const semesterParams = {
	semester: z
		.enum(['ZS', 'LS'])
		.optional()
		.describe('ZS = winter (September to January), LS = summer (February to June). Leave out for the semester students plan now.'),
	academic_year: z
		.union([z.number().int(), z.string().regex(/^\d{4}(\/\d{4})?$/, 'Write the academic year as 2026 or 2026/2027.')])
		.transform(value => Number(String(value).slice(0, 4)))
		.optional()
		.describe('First calendar year of the academic year: 2026 means 2026/2027, whose LS is in spring 2027. Leave out for the current one.')
}

export function shortSemester({ semester, year }: AcademicSemester): string {
	return `${semester} ${year}/${year + 1}`
}

export function isSameSemester(a: AcademicSemester | null, b: AcademicSemester | null): boolean {
	return a?.semester === b?.semester && a?.year === b?.year
}

/** The semester in words, always with its relation to the one students plan now: "LS 2026" alone reads as last spring. */
export function describeSemester(period: AcademicSemester): string {
	const planned = getUpcomingPeriod()
	const months = period.semester === 'ZS' ? `winter, September ${period.year} to January ${period.year + 1}` : `summer, February to June ${period.year + 1}`
	const relation = isSameSemester(period, planned)
		? 'this is the semester students plan now'
		: `this is NOT the semester students plan now, which is ${shortSemester(planned)}`
	return `${shortSemester(period)} (${months}); ${relation}`
}

export function requestedSemester(input: { semester?: InSISSemester; academic_year?: number }): AcademicSemester {
	const planned = getUpcomingPeriod()
	return { semester: input.semester ?? planned.semester, year: input.academic_year ?? planned.year }
}
