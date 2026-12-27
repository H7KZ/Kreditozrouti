import type { CourseUnitSlotDTO, Day } from '@kreditozrouti/types'
import { INSIS_DAY_NORM } from '@kreditozrouti/core/domain/constants'
import { compareDateStrings, getDayFromDate, parseDateString } from '@kreditozrouti/core/domain/day'
import { DAYS_ORDER } from '@web/constants/timetable.ts'

export { compareDateStrings, getDayFromDate, parseDateString }

export function getSlotDay(slot: CourseUnitSlotDTO): Day | null {
	return slot.day ?? (slot.date ? getDayFromDate(slot.date) : null)
}

// TEMP: migrate old InSIS Czech day strings to canonical Day values - remove after 2026-07-25
export function migrateLegacyDay(day: string | null | undefined): Day | undefined {
	if (!day) return undefined
	return (INSIS_DAY_NORM[day] ?? day) as Day
}

/** `YYYY-MM-DD` of a DD.MM.YYYY date, which `new Date()` cannot read. */
export function toIsoDate(date: string): string {
	const [day = '', month = '', year = ''] = date.split('.')
	return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}

export function getDayIndex(day: Day | null | undefined): number {
	if (!day) return 999
	const index = DAYS_ORDER.indexOf(day)
	return index === -1 ? 999 : index
}
