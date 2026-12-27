import type { CourseLike, SlotLike } from '../domain/courseFit.js'
import type { CoursesFilter, Database, ScheduledUnit, TimeSelection } from '@kreditozrouti/types'
import type { Kysely } from 'kysely'
import { CourseTable, CourseUnitSlotTable, CourseUnitTable } from '@kreditozrouti/types'
import { INSIS_DAY_NORM } from '../domain/constants.js'
import { courseFits } from '../domain/courseFit.js'

/** `DD.MM.YYYY` of a requested date, the way slots store theirs. A date without a time is parsed as UTC midnight. */
function toSlotDate(date: Date | string): string {
	const iso = typeof date === 'string' ? date : date.toISOString()
	return iso.slice(0, 10).split('-').reverse().join('.')
}

/** A requested busy time in the shape of the clash rule. */
export function toBusyTime(selection: TimeSelection): ScheduledUnit & { courseId?: number } {
	return {
		courseId: selection.course_id,
		day: selection.day ?? undefined,
		date: selection.date ? toSlotDate(selection.date) : undefined,
		weeks: selection.weeks,
		period: selection.period,
		timeFrom: selection.time_from,
		timeTo: selection.time_to
	}
}

/** Ids of the courses that have no choice of classes free of the busy times. */
export function findClashingCourses(courses: Iterable<CourseLike & { id: number }>, excludeTimes: readonly TimeSelection[]): number[] {
	const busy = [...new Map(excludeTimes.map(time => [JSON.stringify({ ...time, slot_id: undefined }), toBusyTime(time)])).values()]
	const clashing: number[] = []
	for (const course of courses) {
		// Another class of a course already in the timetable would replace the present one.
		const others = busy.filter(time => time.courseId === undefined || time.courseId !== course.id)
		if (others.length > 0 && !courseFits(course, others)) clashing.push(course.id)
	}
	return clashing
}

async function loadCourseTimes(db: Kysely<Database>, filters: Partial<CoursesFilter>) {
	const rows = await db
		.selectFrom(`${CourseTable._table} as c`)
		.innerJoin(`${CourseUnitTable._table} as u`, 'u.course_id', 'c.id')
		.innerJoin(`${CourseUnitSlotTable._table} as s`, 's.unit_id', 'u.id')
		.select(['c.id as course_id', 'c.semester', 'c.year', 's.unit_id', 's.id', 's.type', 's.frequency', 's.day', 's.date', 's.time_from', 's.time_to'])
		.$if(!!filters.ids?.length, q => q.where('c.id', 'in', filters.ids!))
		.$if(!!filters.semesters?.length, q => q.where('c.semester', 'in', filters.semesters!))
		.$if(!!filters.years?.length, q => q.where('c.year', 'in', filters.years!))
		.execute()

	const courses = new Map<number, CourseLike & { id: number; units: { id: number; slots: SlotLike[] }[] }>()
	const units = new Map<number, { id: number; slots: SlotLike[] }>()
	for (const { course_id, semester, year, unit_id, day, ...slot } of rows) {
		let course = courses.get(course_id)
		if (!course) courses.set(course_id, (course = { id: course_id, semester, year, units: [] }))
		let unit = units.get(unit_id)
		if (!unit) {
			unit = { id: unit_id, slots: [] }
			units.set(unit_id, unit)
			course.units.push(unit)
		}
		unit.slots.push({ ...slot, day: day ? INSIS_DAY_NORM[day] : null })
	}
	return courses.values()
}

/**
 * Ids of the courses that `exclude_times` rules out. Only the clash rule in `domain` decides, so the search agrees with
 * the timetable, the optimizer and the MCP tools.
 */
export async function findExcludedCourses(db: Kysely<Database>, filters: Partial<CoursesFilter>, excludeTimes: readonly TimeSelection[]): Promise<number[]> {
	return findClashingCourses(await loadCourseTimes(db, filters), excludeTimes)
}
