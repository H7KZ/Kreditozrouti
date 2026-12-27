import { expect, it } from 'vitest'
import { groupUnitsByDay } from './timetable'

it('puts a class on a date under the weekday of the date, and leaves out one without a time', () => {
	const byDay = groupUnitsByDay([{ slotId: 1, day: 'monday' as const }, { slotId: 2, date: '24.02.2027' }, { slotId: 3, date: '27.02.2027' }, { slotId: 4 }])
	const placed = [...byDay].filter(([, units]) => units.length > 0).map(([day, units]) => [day, units.map(({ slotId }) => slotId)])
	expect(placed).toEqual([
		['monday', [1]],
		['wednesday', [2]],
		['saturday', [3]]
	])
})
