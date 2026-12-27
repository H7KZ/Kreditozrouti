import type { ScheduledUnit } from '@kreditozrouti/types'
import { findClashingCourses } from '@kreditozrouti/core/course-search'
import {
	canChooseOneOfEach,
	courseFits,
	getTeachingWeeks,
	meetingsInBlockedTime,
	placeableKinds,
	scheduledDay,
	unitsCampusConflict,
	unitsConflict,
	weekParity
} from '@kreditozrouti/core/domain'
import { describe, expect, it } from 'vitest'

const summer = { semester: 'LS', year: 2026 } as const
const winter = { semester: 'ZS', year: 2026 } as const

const weekly = (overrides: Partial<ScheduledUnit> = {}): ScheduledUnit => ({ day: 'monday', timeFrom: 600, timeTo: 690, period: summer, ...overrides })
const onDate = (date: string, overrides: Partial<ScheduledUnit> = {}): ScheduledUnit => ({ date, timeFrom: 600, timeTo: 690, period: summer, ...overrides })

describe('unitsConflict', () => {
	it('compares a class on a date with a weekly one by the weekday of the date', () => {
		expect(unitsConflict(weekly(), onDate('05.04.2027'))).toBe(true)
		expect(unitsConflict(weekly({ day: 'tuesday' }), onDate('05.04.2027'))).toBe(false)
	})

	it('lets a weekly class and a date outside the teaching weeks stand together', () => {
		expect(unitsConflict(weekly({ day: 'tuesday' }), onDate('01.06.2027'))).toBe(false)
		expect(unitsConflict(onDate('01.06.2027'), weekly({ day: 'tuesday' }))).toBe(false)
	})

	it('still counts a date just outside the usual weeks, because the dean can move them', () => {
		expect(unitsConflict(weekly(), onDate('17.05.2027'))).toBe(true)
	})

	it('never lets classes of two semesters clash', () => {
		expect(unitsConflict(weekly(), weekly({ period: winter }))).toBe(false)
		expect(unitsConflict(weekly(), weekly({ period: undefined }))).toBe(true)
	})

	it('never lets the meetings of one unit clash', () => {
		expect(unitsConflict(weekly({ unitId: 7 }), weekly({ unitId: 7 }))).toBe(false)
		expect(unitsConflict(weekly({ unitId: 7 }), weekly({ unitId: 8 }))).toBe(true)
	})

	it('tells odd and even weeks apart', () => {
		expect(unitsConflict(weekly({ weeks: 'odd' }), weekly({ weeks: 'even' }))).toBe(false)
		expect(unitsConflict(weekly({ weeks: 'odd' }), weekly())).toBe(true)
		// Monday 5 April 2027 is in ISO week 14.
		expect(unitsConflict(weekly({ weeks: 'even' }), onDate('05.04.2027'))).toBe(true)
		expect(unitsConflict(weekly({ weeks: 'odd' }), onDate('05.04.2027'))).toBe(false)
	})

	it('needs the same date when both have one', () => {
		expect(unitsConflict(onDate('05.04.2027'), onDate('05.04.2027'))).toBe(true)
		expect(unitsConflict(onDate('05.04.2027'), onDate('12.04.2027'))).toBe(false)
	})
})

describe('unitsCampusConflict', () => {
	it('follows the same days as a clash', () => {
		const zizkov = weekly({ location: 'RB 101' })
		const jizak = { location: 'JM 101', timeFrom: 700, timeTo: 790 }
		expect(unitsCampusConflict(zizkov, weekly(jizak))).toBe(true)
		expect(unitsCampusConflict(zizkov, onDate('05.04.2027', jizak))).toBe(true)
		expect(unitsCampusConflict(zizkov, onDate('07.06.2027', jizak))).toBe(false)
		expect(unitsCampusConflict(zizkov, weekly({ ...jizak, period: winter }))).toBe(false)
	})

	it.each([
		['one minute too little', 'JM 101', 729, true],
		['just enough time', 'JM 101', 730, false],
		['an online class', 'Online', 700, false],
		['a class without a room', undefined, 700, false]
	])('judges the way from Zizkov: %s', (_case, location, timeFrom, isTooShort) => {
		const before = weekly({ location: 'RB 101', timeFrom: 600, timeTo: 690 })
		const after = weekly({ location, timeFrom, timeTo: timeFrom + 90 })
		expect(unitsCampusConflict(before, after)).toBe(isTooShort)
		expect(unitsCampusConflict(after, before)).toBe(isTooShort)
	})
})

describe('calendar rules', () => {
	it.each([
		[winter, '2026-9-21', '2026-12-18'],
		[summer, '2027-2-15', '2027-5-14'],
		[{ semester: 'LS', year: 2025 } as const, '2026-2-16', '2026-5-15']
	])('teaching weeks of %o', (semester, start, end) => {
		const text = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-')
		const weeks = getTeachingWeeks(semester)
		expect([text(weeks.start), text(weeks.end)]).toEqual([start, end])
	})

	it.each([
		['2026-12-31', 'odd'],
		['2027-01-03', 'odd'],
		['2027-01-04', 'odd'],
		['2027-01-11', 'even']
	])('ISO week of %s is %s', (iso, parity) => {
		const [year, month, day] = iso.split('-').map(Number)
		expect(weekParity(new Date(year, month - 1, day))).toBe(parity)
	})

	it('reads dates with and without leading zeros and refuses days that do not exist', () => {
		expect(scheduledDay({ date: '05.04.2027' })).toBe('monday')
		expect(scheduledDay({ date: '5.4.2027' })).toBe('monday')
		expect(scheduledDay({ date: '31.02.2027' })).toBeNull()
		expect(scheduledDay({ date: '2027-04-05' })).toBeNull()
	})

	it('takes the weekday from the date before the stored weekday', () => {
		expect(scheduledDay({ date: '27.02.2027' })).toBe('saturday')
		expect(scheduledDay({ day: 'friday' })).toBe('friday')
		expect(scheduledDay({})).toBeNull()
	})
})

let nextId = 1

type Time = [day: ScheduledUnit['day'], from: number, to: number] | [date: string, from: number, to: number]

function unit(type: string, ...times: Time[]) {
	const id = nextId++
	return {
		id,
		slots: times.map(([when, time_from, time_to]) => ({
			id: nextId++,
			type,
			frequency: 'weekly',
			day: when?.includes('.') ? null : (when as ScheduledUnit['day']),
			date: when?.includes('.') ? when : null,
			time_from,
			time_to
		}))
	}
}

const course = <T>(id: number, ...units: T[]) => ({ id, ...summer, units })
const monday = weekly({ timeFrom: 600, timeTo: 690 })

describe('courseFits', () => {
	it('needs a free class of every kind, not one free slot in the course', () => {
		const freeLectureOnly = course(1, unit('Přednáška', ['tuesday', 600, 690]), unit('Cvičení', ['monday', 600, 690]))
		expect(courseFits(freeLectureOnly, [monday])).toBe(false)
		expect(courseFits(freeLectureOnly, [])).toBe(true)
	})

	it('judges a class by all its meetings', () => {
		const twiceAWeek = course(1, unit('Cvičení', ['tuesday', 600, 690], ['monday', 600, 690]))
		expect(courseFits(twiceAWeek, [monday])).toBe(false)
	})

	it('needs the lecture and the exercise to fit next to each other', () => {
		const clashingInside = course(1, unit('Přednáška', ['friday', 600, 690]), unit('Cvičení', ['friday', 630, 720]))
		expect(courseFits(clashingInside, [monday])).toBe(false)
	})

	it('keeps a course whose times are not published', () => {
		expect(courseFits(course(1), [monday])).toBe(true)
	})
})

describe('what a timetable can be made of', () => {
	const untimed = (type: string) => {
		const { id, slots } = unit(type, [undefined, 0, 0])
		return { id, slots: slots.map(slot => ({ ...slot, time_from: null, time_to: null })) }
	}

	it('is no course with a kind of teaching that has no published time', () => {
		expect(placeableKinds(course(1, unit('Přednáška', ['monday', 600, 690]), untimed('Cvičení')))).toBeNull()
		expect(placeableKinds(course(1))).toBeNull()
	})

	it('is only the classes with a time when some of a kind have none', () => {
		const kinds = placeableKinds(course(1, unit('Přednáška', ['monday', 600, 690]), untimed('Přednáška')))
		expect(kinds?.map(([type, options]) => [type, options.length])).toEqual([['lecture', 1]])
	})

	it('names the meetings in a blocked time, those on a date by their weekday', () => {
		const [[, [option]]] = placeableKinds(course(1, unit('Přednáška', ['monday', 600, 690], ['05.04.2027', 800, 890], ['06.04.2027', 600, 690])))!
		const monday = { day: 'monday', time_from: 0, time_to: 1439 } as const
		expect(meetingsInBlockedTime(option, [monday]).map(meeting => meeting.timeFrom)).toEqual([600, 800])
		expect(meetingsInBlockedTime(option, [{ ...monday, time_to: 600 }])).toEqual([])
	})

	it.each([
		['ends during the class', 570, 630, true],
		['begins during the class', 660, 720, true],
		['lies within the class', 630, 660, true],
		['covers the class', 570, 720, true],
		['ends as the class begins', 510, 600, false],
		['begins as the class ends', 690, 750, false]
	])('sees a class in a blocked time that %s', (_case, time_from, time_to, isBlocked) => {
		const [[, [option]]] = placeableKinds(course(1, unit('Přednáška', ['monday', 600, 690])))!
		expect(meetingsInBlockedTime(option, [{ day: 'monday', time_from, time_to }])).toHaveLength(isBlocked ? 1 : 0)
	})

	it('needs one class of every kind that clashes with no other', () => {
		const listOf = (...times: Time[]) => placeableKinds(course(1, ...times.map(time => unit('Přednáška', time))))![0][1]
		expect(canChooseOneOfEach([listOf(['monday', 600, 690]), listOf(['monday', 630, 720], ['friday', 600, 690])])).toBe(true)
		expect(canChooseOneOfEach([listOf(['monday', 600, 690]), listOf(['monday', 630, 720])])).toBe(false)
		expect(canChooseOneOfEach([listOf(['monday', 600, 690]), []])).toBe(false)
	})
})

describe('findClashingCourses', () => {
	const mondayOnly = course(1, unit('Přednáška', ['monday', 600, 690]))
	const tuesdayOnly = course(2, unit('Přednáška', ['tuesday', 600, 690]))
	const aprilMondays = course(3, unit('Přednáška', ['05.04.2027', 600, 690], ['12.04.2027', 600, 690]))
	const all = [mondayOnly, tuesdayOnly, aprilMondays]

	it('keeps weekly courses of other days when a class on a date is in the timetable', () => {
		expect(findClashingCourses(all, [{ date: '2027-04-05', time_from: 600, time_to: 690 }])).toEqual([1, 3])
		expect(findClashingCourses(all, [{ date: new Date('2027-04-19'), time_from: 600, time_to: 690 }])).toEqual([1])
	})

	it('finds classes on dates that fall on a busy weekday', () => {
		expect(findClashingCourses(all, [{ day: 'monday', time_from: 600, time_to: 690 }])).toEqual([1, 3])
	})

	it('does not judge a course against its own class, which another one would replace', () => {
		expect(findClashingCourses(all, [{ course_id: 1, day: 'monday', time_from: 600, time_to: 690 }])).toEqual([3])
	})
})
