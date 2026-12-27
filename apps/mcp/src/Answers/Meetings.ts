import type { ClassOption, Meeting } from '@kreditozrouti/core/domain'
import type { Day, TimeSelection, WeekParity } from '@kreditozrouti/types'
import { compareDateStrings, minutesToTime, scheduledDay } from '@kreditozrouti/core/domain'
import { DayValues } from '@kreditozrouti/types'

/** Meetings at the same time and place. `dates` are ISO dates, missing for a class that meets through the semester. */
export interface MeetingGroup {
	day: Day | null
	time: string
	weeks?: 'odd weeks only' | 'even weeks only'
	dates?: string[]
	room?: string
}

const WEEKS: Record<WeekParity, MeetingGroup['weeks']> = { odd: 'odd weeks only', even: 'even weeks only' }

/** True when the class has a meeting that overlaps one of the weekly windows. */
export function meetsWithin(option: ClassOption, windows: readonly TimeSelection[]): boolean {
	return option.meetings.some(meeting =>
		windows.some(window => window.day === scheduledDay(meeting) && meeting.timeFrom < window.time_to && meeting.timeTo > window.time_from)
	)
}

/** `DD.MM.YYYY` of InSIS as an ISO date, which no reader can take for month and day. */
export function isoDate(date: string): string {
	return date
		.split('.')
		.reverse()
		.map(part => part.padStart(2, '0'))
		.join('-')
}

/** Place of a meeting in the week, Monday morning first. */
function weekPosition(meeting: Meeting): number {
	const day = scheduledDay(meeting)
	return (day ? DayValues.indexOf(day) : DayValues.length) * 24 * 60 + meeting.timeFrom
}

/** Orders classes by their first meeting in the week. */
export function compareByWeek(a: ClassOption, b: ClassOption): number {
	const first = (option: ClassOption) => Math.min(...option.meetings.map(weekPosition))
	return first(a) - first(b) || 0
}

/** Joins meetings that differ only in the date, in the order of the week. */
export function groupMeetings(meetings: readonly Meeting[]): MeetingGroup[] {
	const groups = new Map<string, { sort: number; group: MeetingGroup }>()
	const sorted = [...meetings].sort((a, b) => compareDateStrings(a.date ?? '', b.date ?? ''))
	for (const meeting of sorted) {
		const day = scheduledDay(meeting)
		const key = [day, meeting.timeFrom, meeting.timeTo, meeting.weeks, meeting.location, Boolean(meeting.date)].join('|')
		let entry = groups.get(key)
		if (!entry) {
			entry = {
				sort: weekPosition(meeting),
				group: {
					day,
					time: `${minutesToTime(meeting.timeFrom)}-${minutesToTime(meeting.timeTo)}`,
					...(meeting.weeks && { weeks: WEEKS[meeting.weeks] }),
					...(meeting.date && { dates: [] }),
					...(meeting.location && { room: meeting.location })
				}
			}
			groups.set(key, entry)
		}
		if (meeting.date) entry.group.dates?.push(isoDate(meeting.date))
	}
	return [...groups.values()].sort((a, b) => a.sort - b.sort).map(({ group }) => group)
}

/** More dates than this are given as a count with the first and the last one. */
const LISTED_DATES = 3

/** One line such as "monday 16:15-17:45" or "wednesday 16:15-19:30 on 2027-02-17, 2027-03-03". */
export function describeGroup({ day, time, weeks, dates }: MeetingGroup, listedDates = LISTED_DATES): string {
	let text = `${day ?? 'unknown day'} ${time}`
	if (weeks) text += ` (${weeks})`
	if (dates && dates.length > listedDates) text += ` on ${dates.length} dates from ${dates[0]} to ${dates.at(-1)}`
	else if (dates) text += ` on ${dates.join(', ')}`
	return text
}

/** Lines for the meetings, without repeating a time that only the room tells apart. */
export function describeMeetings(meetings: readonly Meeting[], listedDates?: number): string[] {
	return [...new Set(groupMeetings(meetings).map(group => describeGroup(group, listedDates)))]
}
