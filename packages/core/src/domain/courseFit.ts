import type { AcademicSemester, CourseUnitType, Day, ScheduledUnit, SlotFrequency, TimeSelection } from '@kreditozrouti/types'
import { getSlotType } from './insis.js'
import { scheduledDay, slotWeeks, unitsConflict } from './timetable.js'

/** Slot fields the rules here read. API and database slots both have them. */
export interface SlotLike {
	id: number
	type?: string | null
	frequency?: SlotFrequency | null
	day?: Day | null
	date?: string | null
	time_from: number | null
	time_to: number | null
	location?: string | null
}

/** Course fields the rules here read. */
export interface CourseLike {
	semester?: AcademicSemester['semester'] | null
	year?: number | null
	units?: readonly { id: number; slots?: readonly SlotLike[] }[]
}

/** One meeting of a class: a slot placed in the week or on a date. */
export interface Meeting extends ScheduledUnit {
	slotId: number
	unitId: number
}

/**
 * What a student registers: one unit with all its meetings. A class that meets twice a week or on six dates is one
 * choice, never several.
 */
export interface ClassOption {
	unitId: number
	unitType: CourseUnitType
	/** Empty when InSIS has not published a time yet. */
	meetings: Meeting[]
}

/** Classes of a course by the kind of teaching, in the order they are stored. */
export function classOptions(course: CourseLike): Map<CourseUnitType, ClassOption[]> {
	const period = course.semester && course.year != null ? { semester: course.semester, year: course.year } : undefined
	const byType = new Map<CourseUnitType, ClassOption[]>()

	for (const unit of course.units ?? []) {
		const ofUnit = new Map<CourseUnitType, ClassOption>()
		for (const slot of unit.slots ?? []) {
			const unitType = getSlotType(slot)
			let option = ofUnit.get(unitType)
			if (!option) {
				option = { unitId: unit.id, unitType, meetings: [] }
				ofUnit.set(unitType, option)
				byType.set(unitType, [...(byType.get(unitType) ?? []), option])
			}
			if (slot.time_from == null || slot.time_to == null || (!slot.day && !slot.date)) continue
			option.meetings.push({
				slotId: slot.id,
				unitId: unit.id,
				day: slot.day ?? undefined,
				date: slot.date ?? undefined,
				weeks: slotWeeks(slot.frequency),
				timeFrom: slot.time_from,
				timeTo: slot.time_to,
				location: slot.location ?? undefined,
				period
			})
		}
	}
	return byType
}

/**
 * Classes with published times by the kind of teaching, or null when a kind has none. Such a course cannot be placed in
 * a timetable, because the missing part could meet at any time.
 */
export function placeableKinds(course: CourseLike): [CourseUnitType, ClassOption[]][] | null {
	const kinds = [...classOptions(course)].map(([type, options]): [CourseUnitType, ClassOption[]] => [
		type,
		options.filter(option => option.meetings.length > 0)
	])
	return kinds.length > 0 && kinds.every(([, options]) => options.length > 0) ? kinds : null
}

/** Meetings of a class within times that must stay free. A meeting on a date counts by the weekday of the date. */
export function meetingsInBlockedTime(option: ClassOption, windows: readonly TimeSelection[] = []): Meeting[] {
	return option.meetings.filter(meeting =>
		windows.some(window => window.day && scheduledDay(meeting) === window.day && meeting.timeFrom < window.time_to && meeting.timeTo > window.time_from)
	)
}

/** True when any meeting of one class overlaps any meeting of the other. */
export function meetingsConflict(a: readonly ScheduledUnit[], b: readonly ScheduledUnit[]): boolean {
	return a.some(one => b.some(other => unitsConflict(one, other)))
}

/**
 * True when one class of every kind the course teaches can be chosen without a clash, both with the busy times and with
 * each other. A course without published times fits, because nothing says otherwise.
 */
export function courseFits(course: CourseLike, busy: readonly ScheduledUnit[]): boolean {
	return canChooseOneOfEach([...classOptions(course).values()].map(options => options.filter(option => !meetingsConflict(option.meetings, busy))))
}

/** True when one class can be taken from every list without a clash between them. */
export function canChooseOneOfEach(kinds: readonly (readonly ClassOption[])[]): boolean {
	if (kinds.some(options => options.length === 0)) return false

	const choose = (kind: number, chosen: readonly Meeting[]): boolean => {
		const options = kinds[kind]
		if (!options) return true
		return options.some(option => !meetingsConflict(option.meetings, chosen) && choose(kind + 1, [...chosen, ...option.meetings]))
	}
	return choose(0, [])
}
