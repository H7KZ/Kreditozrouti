import type { Day } from '@kreditozrouti/types'
import type { PersistedScheduleSlotsState, SavedScheduleSlot, SelectedCourseUnit } from '@web/types'
import { scheduledDay } from '@kreditozrouti/core/domain/timetable'
import { ALL_DAYS } from '@web/constants/timetable'
import { toIsoDate } from '@web/utils/day'

export {
	CAMPUS_TRAVEL_MINUTES,
	checkCourseCompleteness,
	getCampus,
	scheduledDay,
	slotWeeks,
	unitsCampusConflict,
	unitsConflict
} from '@kreditozrouti/core/domain/timetable'
export type { Campus } from '@kreditozrouti/types'

/** Classes under the day they are on. One that meets on a date stands under the weekday of the date. */
export function groupUnitsByDay<T extends { day?: Day; date?: string }>(units: readonly T[]): Map<Day, T[]> {
	const byDay = new Map<Day, T[]>(ALL_DAYS.map(day => [day, []]))
	for (const unit of units) {
		const day = scheduledDay(unit)
		if (day) byDay.get(day)!.push(unit)
	}
	return byDay
}

/** Names a class by what the student sees. InSIS data gives every class of a course a new id whenever the course changes. */
export function classKey(unit: SelectedCourseUnit): string {
	return [unit.courseId, unit.unitType, unit.date ? toIsoDate(unit.date) : unit.day, unit.timeFrom, unit.timeTo, unit.weeks, unit.lecturer].join('|')
}

/**
 * True when `after` holds the classes of `before` in the same order. A class that has only got its weeks from InSIS is
 * still the same: the app takes them over by itself.
 */
export function holdsSameClasses(before: readonly SelectedCourseUnit[], after: readonly SelectedCourseUnit[]): boolean {
	const isSame = (unit: SelectedCourseUnit, now: SelectedCourseUnit) => classKey(unit) === classKey({ ...now, weeks: unit.weeks && now.weeks })
	return before.length === after.length && before.every((unit, index) => isSame(unit, after[index]!))
}

/** The same for all saved timetables, with their names and the one that is open. */
export function holdsSameSchedules(before: PersistedScheduleSlotsState, after: PersistedScheduleSlotsState): boolean {
	const isSame = (slot: SavedScheduleSlot, now: SavedScheduleSlot) => slot.id === now.id && slot.name === now.name && holdsSameClasses(slot.units, now.units)
	return (
		before.activeSlotId === after.activeSlotId &&
		before.slots.length === after.slots.length &&
		before.slots.every((slot, index) => isSame(slot, after.slots[index]!))
	)
}
