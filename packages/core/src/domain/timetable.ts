import type {
	AcademicSemester,
	Campus,
	CourseUnitType,
	Day,
	KnownCampus,
	ScheduledCourseUnit,
	ScheduledUnit,
	SlotFrequency,
	WeekParity
} from '@kreditozrouti/types'
import { KnownCampusValues } from '@kreditozrouti/types'
import { getDayFromDate, parseDateString, remember, weekParity } from './day.js'
import { isTeachingDate, semesterOfDate } from './period.js'

/** Minimum travel time in minutes required between the two VŠE campuses. */
export const CAMPUS_TRAVEL_MINUTES = 40

/**
 * First word of a room location per campus: building codes, and the two assembly halls InSIS writes by name.
 */
export const CAMPUS_LOCATION_PREFIXES: Record<KnownCampus, readonly string[]> = {
	'jizni-mesto': ['JM'],
	zizkov: ['RB', 'NB', 'IB', 'SB', 'VENCOVSKÉHO', 'LIKEŠOVA']
}

/**
 * Determine which VŠE campus a room location string belongs to.
 */
export function getCampus(location: string | null | undefined): Campus {
	if (!location) return 'unknown'
	const prefix = (location.trim().split(/[.\-\s]/)[0] ?? '').toUpperCase()
	for (const campus of KnownCampusValues) {
		if (CAMPUS_LOCATION_PREFIXES[campus].includes(prefix)) return campus
	}
	return 'unknown'
}

/** Weekday a unit is on, taken from its date when it has one. */
export function scheduledDay(unit: Pick<ScheduledUnit, 'day' | 'date'>): Day | null {
	return getDayFromDate(unit.date) ?? unit.day ?? null
}

/** Calendar weeks of a stored slot, or undefined when it meets every week or on single dates. */
export function slotWeeks(frequency: SlotFrequency | null | undefined): WeekParity | undefined {
	if (frequency === 'odd_week') return 'odd'
	if (frequency === 'even_week') return 'even'
	return undefined
}

const parityOfDate = remember((date): WeekParity | null => {
	const day = parseDateString(date)
	return day && weekParity(day)
})

/** The key is the date, the semester and the year: a date can be judged against a semester it does not lie in. */
const isTaughtOn = remember((key): boolean => {
	const [date = '', semester, year] = key.split(' ')
	const day = parseDateString(date)
	if (!day) return true
	return isTeachingDate(day, semester ? { semester: semester as AcademicSemester['semester'], year: Number(year) } : semesterOfDate(day))
})

/** True when a weekly class is taught on the given date. */
function meetsOn(weekly: ScheduledUnit, date: string, semester: AcademicSemester | undefined): boolean {
	if (weekly.weeks && weekly.weeks !== (parityOfDate(date) ?? weekly.weeks)) return false
	return isTaughtOn(semester ? `${date} ${semester.semester} ${semester.year}` : date)
}

/** True when two units can meet on the same calendar day, whatever their hours. */
function shareADay(a: ScheduledUnit, b: ScheduledUnit): boolean {
	if (a.unitId != null && a.unitId === b.unitId) return false
	if (a.period && b.period && (a.period.semester !== b.period.semester || a.period.year !== b.period.year)) return false

	const day = scheduledDay(a)
	if (!day || day !== scheduledDay(b)) return false

	if (a.date && b.date) return a.date === b.date
	if (a.date) return meetsOn(b, a.date, b.period ?? a.period)
	if (b.date) return meetsOn(a, b.date, a.period ?? b.period)
	return !a.weeks || !b.weeks || a.weeks === b.weeks
}

/**
 * Returns true when two scheduled units overlap in time on a day they are both taught. A class on a single date and a
 * weekly one clash only when the weekly one is taught that week.
 */
export function unitsConflict(a: ScheduledUnit, b: ScheduledUnit): boolean {
	return a.timeFrom < b.timeTo && b.timeFrom < a.timeTo && shareADay(a, b)
}

/**
 * Returns true when two scheduled units are on different campuses and the gap
 * between them is less than CAMPUS_TRAVEL_MINUTES, making cross-campus travel
 * physically impossible. Hard overlaps are excluded.
 */
export function unitsCampusConflict(a: ScheduledUnit, b: ScheduledUnit): boolean {
	const gap = Math.max(a.timeFrom, b.timeFrom) - Math.min(a.timeTo, b.timeTo)
	if (gap < 0 || gap >= CAMPUS_TRAVEL_MINUTES) return false
	const aCampus = getCampus(a.location)
	const bCampus = getCampus(b.location)
	if (aCampus === 'unknown' || bCampus === 'unknown' || aCampus === bCampus) return false
	return shareADay(a, b)
}

/**
 * Checks whether all required unit types for a course are covered by the
 * selected units, using the snapshotted available types stored in each unit.
 */
export function checkCourseCompleteness(units: ScheduledCourseUnit[]): {
	isIncomplete: boolean
	missingTypes: CourseUnitType[]
} {
	const first = units[0]
	if (!first?.snapshotAvailableTypes || first.snapshotAvailableTypes.length === 0) {
		return { isIncomplete: false, missingTypes: [] }
	}
	const availableTypes = new Set<CourseUnitType>(first.snapshotAvailableTypes)
	const selectedTypes = new Set(units.map(u => u.unitType))
	const missingTypes: CourseUnitType[] = []
	for (const type of availableTypes) {
		if (!selectedTypes.has(type)) missingTypes.push(type)
	}
	return { isIncomplete: missingTypes.length > 0 && selectedTypes.size > 0, missingTypes }
}
