// @vitest-environment jsdom
import type { SelectedCourseUnit } from '@web/types'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useCompletedCoursesStore } from '@web/stores/completed-courses.store'
import { useScheduleSlotsStore } from '@web/stores/schedule-slots.store'
import { useTimetableStore } from '@web/stores/timetable.store'
import { useWizardStore } from '@web/stores/wizard.store'
import { onStorageNotice } from '@web/utils/localstorage'

const { i18n } = vi.hoisted(() => ({ i18n: { i18n: { global: { t: (key: string) => key, locale: { value: 'cs' } } } } }))
vi.mock('@web/index', () => i18n)
vi.mock('@web/i18n', () => ({ ...i18n, default: i18n.i18n }))
vi.mock('@web/analytics', () => ({ default: { track: vi.fn() } }))
vi.mock('@web/services', () => ({
	fetchStudologStats: vi.fn(),
	fetchStudyPlans: vi.fn().mockResolvedValue({ data: [], facets: { years: [], levels: [], faculties: [] } }),
	fetchStudyPlanCourses: vi.fn().mockResolvedValue({ data: [] })
}))

const unit = (id: number, changes: Partial<SelectedCourseUnit> = {}): SelectedCourseUnit => ({
	courseId: id,
	courseIdent: `C${id}`,
	courseTitle: '',
	courseTitleCs: '',
	courseTitleEn: '',
	unitId: id,
	slotId: id,
	unitType: 'lecture',
	day: 'monday',
	timeFrom: 555,
	timeTo: 645,
	...changes
})

/** What a reload or another tab starts with: empty stores that read the storage. */
function openTab() {
	const pinia = createPinia()
	setActivePinia(pinia)
	const stores = { timetable: useTimetableStore(), slots: useScheduleSlotsStore(), wizard: useWizardStore(), completed: useCompletedCoursesStore() }
	stores.slots.hydrate()
	stores.timetable.hydrate()
	stores.wizard.hydrate()
	return stores
}

const changeInOtherTab = (key: string, change: (state: Record<string, unknown>) => void) => {
	const state = JSON.parse(localStorage.getItem(`kreditozrouti:${key}`) ?? '{}') as Record<string, unknown>
	change(state)
	localStorage.setItem(`kreditozrouti:${key}`, JSON.stringify(state))
	window.dispatchEvent(new StorageEvent('storage', { key: `kreditozrouti:${key}` }))
}

const notices: string[] = []
onStorageNotice(notice => notices.push(notice))

beforeEach(() => {
	localStorage.clear()
	notices.length = 0
})

describe('wizard and completed courses', () => {
	it('survive a reload together after a course is ticked', () => {
		const tab = openTab()
		tab.wizard.selectFaculty('FIS')
		tab.wizard.selectYear(2024)
		tab.wizard.toggleStudyPlan(554, 'B-AIN1', 'Informatika')
		tab.wizard.completeWizard()
		tab.completed.toggleCompletedCourse('4IT101')

		const { wizard, completed } = openTab()
		expect(wizard.completed).toBe(true)
		expect(wizard.facultyId).toBe('FIS')
		expect(wizard.studyPlanIds).toEqual([554])
		expect(completed.completedCourseIdents).toEqual(['4IT101'])
	})

	it('start again after a reset, also after a reload', () => {
		const tab = openTab()
		tab.wizard.selectFaculty('FIS')
		tab.wizard.selectYear(2024)
		tab.wizard.toggleStudyPlan(554, 'B-AIN1', 'Informatika')
		tab.completed.toggleCompletedCourse('4IT101')
		tab.wizard.completeWizard()
		tab.wizard.reset()

		const { wizard, completed } = openTab()
		expect([wizard.completed, wizard.facultyId, wizard.currentStep, wizard.studyPlanIds]).toEqual([false, null, 1, []])
		expect(completed.completedCourseIdents).toEqual([])
	})

	it('open at the first step when only the ticks are left in the storage', () => {
		localStorage.setItem('kreditozrouti:wizard', '{"completedCourseIdents":["4IT101"]}')
		const { wizard, completed } = openTab()
		expect([wizard.completed, wizard.currentStep]).toEqual([false, 1])
		expect(completed.completedCourseIdents).toEqual(['4IT101'])
	})
})

describe('a change of the timetable', () => {
	const reopened = () => openTab().timetable.selectedUnits.map(({ courseIdent, unitType, day }) => [courseIdent, unitType, day])

	it('is there after a reload when one class was removed and its course stayed', () => {
		const { timetable } = openTab()
		timetable.loadUnits([unit(1), unit(1, { unitId: 11, slotId: 11, unitType: 'exercise', day: 'friday' })])
		timetable.removeUnit(1)
		expect(reopened()).toEqual([['C1', 'exercise', 'friday']])
	})

	it('is there after a reload when a whole course was removed', () => {
		const { timetable } = openTab()
		timetable.loadUnits([unit(1), unit(2)])
		timetable.removeCourse(1)
		expect(reopened()).toEqual([['C2', 'lecture', 'monday']])
	})
})

describe('everything that is known', () => {
	it('about a class is there after a reload', () => {
		const lecture = unit(1, {
			courseTitle: 'Databáze',
			courseTitleCs: 'Databáze',
			courseTitleEn: 'Databases',
			weeks: 'odd',
			location: 'RB 101',
			lecturer: 'Novák Jan',
			ects: 6,
			snapshotAvailableTypes: ['lecture', 'exercise'],
			period: { semester: 'LS', year: 2026 }
		})
		const block = unit(2, { ...lecture, courseId: 2, unitId: 2, slotId: 2, day: undefined, date: '15.02.2027', weeks: undefined, unitType: 'seminar' })
		const { timetable, slots } = openTab()
		timetable.loadUnits([lecture, block])
		slots.saveCurrentAsSlot('Hlavní', timetable.selectedUnits)

		const reopened = openTab()
		expect(reopened.timetable.selectedUnits).toEqual([lecture, block])
		expect(reopened.slots.slots[0]!.units).toEqual([lecture, block])
	})
})

describe('timetable and saved timetables', () => {
	it('are not lost when two tabs save one after the other', () => {
		const { timetable, slots } = openTab()
		timetable.loadUnits([unit(1)])
		slots.saveCurrentAsSlot('Moje', timetable.selectedUnits)

		changeInOtherTab('schedule-slots', state =>
			(state.slots as unknown[]).push({ id: 'other', name: 'Sdílený', units: [unit(2)], createdAt: 1, updatedAt: 1 })
		)
		changeInOtherTab('timetable', state => (state.selectedUnits = [unit(2)]))
		expect(timetable.selectedCourseIds).toEqual([2])

		slots.clearActiveSlot()
		slots.saveCurrentAsSlot('Další', timetable.selectedUnits)
		expect(openTab().slots.slots.map(slot => slot.name)).toEqual(['Moje', 'Sdílený', 'Další'])
	})

	it('write nothing while they take over a change, so that the tabs do not answer each other', () => {
		const { timetable, slots } = openTab()
		timetable.loadUnits([unit(1)])
		slots.saveCurrentAsSlot('Moje', timetable.selectedUnits)

		const write = vi.spyOn(Storage.prototype, 'setItem')
		changeInOtherTab('timetable', state => (state.selectedUnits = [unit(2)]))
		changeInOtherTab('schedule-slots', state => (state.activeSlotId = null))
		expect(write).toHaveBeenCalledTimes(2)
		write.mockRestore()
	})

	it('say that another tab moved a class to the other weeks, but not that it learned the weeks', () => {
		const { timetable, slots } = openTab()
		timetable.loadUnits([unit(1)])
		slots.saveCurrentAsSlot('Moje', timetable.selectedUnits)
		const meetIn = (weeks: string) => {
			changeInOtherTab('timetable', state => (state.selectedUnits = [{ ...unit(1), weeks }]))
			changeInOtherTab('schedule-slots', state => ((state.slots as { units: unknown[] }[])[0]!.units = [{ ...unit(1), weeks }]))
		}
		meetIn('odd')
		expect(timetable.selectedUnits[0]!.weeks).toBe('odd')
		expect(notices).toEqual([])

		meetIn('even')
		expect(slots.slots[0]!.units[0]!.weeks).toBe('even')
		expect(notices).toEqual(['otherTab', 'otherTab'])
	})

	it('stay empty after a reload once cleared', () => {
		const { timetable } = openTab()
		timetable.loadUnits([unit(1), unit(2)])
		timetable.clearAll()
		expect(openTab().timetable.selectedUnits).toEqual([])
	})
})
