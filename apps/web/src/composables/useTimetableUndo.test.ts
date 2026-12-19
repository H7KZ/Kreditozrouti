import type { SelectedCourseUnit } from '@web/types'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAlertsStore } from '@web/stores/alerts.store'
import { useFiltersStore } from '@web/stores/filters.store'
import { useScheduleSlotsStore } from '@web/stores/schedule-slots.store'
import { useTimetableStore } from '@web/stores/timetable.store'
import { useTimetableUndo } from './useTimetableUndo'

vi.mock('@web/index', () => ({ i18n: { global: { t: (key: string) => key } } }))
vi.mock('@web/analytics', () => ({ default: { track: vi.fn() } }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

const unit = (id: number) =>
	({
		courseId: id,
		courseIdent: `C${id}`,
		unitId: id,
		slotId: id,
		unitType: 'lecture',
		day: 'monday',
		timeFrom: 555,
		timeTo: 645
	}) as unknown as SelectedCourseUnit

function selectedCourses() {
	return useTimetableStore().selectedUnits.map(u => u.courseIdent)
}

function clickUndo() {
	useAlertsStore().alerts[0]!.buttons![0]!.action()
}

beforeEach(() => {
	const stored = new Map<string, string>()
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => stored.get(key) ?? null,
		setItem: (key: string, value: string) => stored.set(key, value),
		removeItem: (key: string) => stored.delete(key)
	})
	setActivePinia(createPinia())
	useTimetableStore().loadUnits([unit(1), unit(2)])
})

describe('useTimetableUndo', () => {
	it('puts a cleared timetable and its saved schedule back', () => {
		const timetable = useTimetableStore()
		const slots = useScheduleSlotsStore()
		slots.saveCurrentAsSlot('Plan A', timetable.selectedUnits)

		useTimetableUndo().withUndo('cleared', () => timetable.clearAll())
		expect(slots.slots[0]!.units).toEqual([])

		clickUndo()
		expect(selectedCourses()).toEqual(['C1', 'C2'])
		expect(slots.slots[0]!.units).toHaveLength(2)
	})

	it('stops offering undo once the timetable changes again, so the later change is not lost', () => {
		const timetable = useTimetableStore()
		const { withUndo } = useTimetableUndo()

		withUndo('first', () => timetable.removeUnit(1))
		withUndo('second', () => timetable.removeUnit(2))
		expect(useAlertsStore().alerts.map(alert => alert.title)).toEqual(['second'])

		timetable.loadUnits([unit(3)])
		expect(useAlertsStore().alerts).toEqual([])
		expect(selectedCourses()).toEqual(['C3'])
	})

	it('keeps the offer when the app only fills in the semesters', () => {
		const timetable = useTimetableStore()
		useTimetableUndo().withUndo('removed', () => timetable.removeUnit(1))
		timetable.recordPeriods([])
		expect(useAlertsStore().alerts).toHaveLength(1)
	})
})

describe('hiding of courses that clash with the timetable', () => {
	it('ends with the timetable', () => {
		const timetable = useTimetableStore()
		const filters = useFiltersStore()
		filters.toggleHideConflicting(timetable.selectedTimesForExclusion)
		expect(filters.mergedExcludeTimes).not.toEqual([])

		timetable.clearAll()
		expect(filters.mergedExcludeTimes).toEqual([])
	})
})
