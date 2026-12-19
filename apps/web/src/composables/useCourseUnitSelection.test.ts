import type { CourseWithRelationsDTO } from '@kreditozrouti/types'
import type { CourseUnitWithSlots } from '@web/types'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useTimetableStore } from '@web/stores/timetable.store'
import { useCourseUnitSelection } from './useCourseUnitSelection'

const { i18n } = vi.hoisted(() => ({ i18n: { i18n: { global: { t: (key: string) => key, locale: { value: 'cs' } } } } }))
vi.mock('@web/index', () => i18n)
vi.mock('@web/i18n', () => ({ ...i18n, default: i18n.i18n }))
vi.mock('@web/analytics', () => ({ default: { track: vi.fn() } }))

const unit = (id: number, type: string, time_from: number) =>
	({ id, slots: [{ id, unit_id: id, type, day: 'tuesday', time_from, time_to: time_from + 90 }] }) as unknown as CourseUnitWithSlots

const course = (id: number, units: CourseUnitWithSlots[]) => ({ id, ident: `C${id}`, year: 2026, semester: 'LS', units }) as unknown as CourseWithRelationsDTO

const early = unit(1, 'exercise', 510)
const overlapping = unit(2, 'exercise', 555)
const lecture = unit(3, 'lecture', 555)

beforeEach(() => {
	vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() })
	setActivePinia(createPinia())
})

describe('clashes shown for the units of an opened course', () => {
	it('leave out the chosen parallel, because another one of the same type replaces it', () => {
		const { handleAddUnit, unitHasConflicts } = useCourseUnitSelection({ course: course(1, [early, overlapping, lecture]) })
		handleAddUnit(early)

		expect(unitHasConflicts(overlapping)).toBe(false)
		handleAddUnit(overlapping)
		expect(useTimetableStore().selectedUnits.map(u => u.unitId)).toEqual([2])
	})

	it('keep a clash with another type of the same course', () => {
		const { handleAddUnit, unitHasConflicts } = useCourseUnitSelection({ course: course(1, [early, overlapping, lecture]) })
		handleAddUnit(early)
		expect(unitHasConflicts(lecture)).toBe(true)
	})

	it('leave out a whole combined unit, also where only its other type overlaps', () => {
		const combined = {
			id: 4,
			slots: [...unit(4, 'exercise', 900).slots, { ...unit(4, 'lecture', 555).slots[0]!, id: 5 }]
		} as unknown as CourseUnitWithSlots
		const { handleAddUnit, unitHasConflicts } = useCourseUnitSelection({ course: course(1, [combined, overlapping]) })
		handleAddUnit(combined)

		expect(unitHasConflicts(overlapping)).toBe(false)
		handleAddUnit(overlapping)
		expect(useTimetableStore().selectedUnits.map(u => u.unitId)).toEqual([2])
	})

	it('keep a clash between two parallels that a shared timetable holds at once', () => {
		const both = course(1, [early, overlapping])
		const timetable = useTimetableStore()
		for (const u of [early, overlapping]) timetable.addUnit(both, u, u.slots[0]!)
		expect(useCourseUnitSelection({ course: both }).unitHasConflicts(overlapping)).toBe(true)
	})

	it('keep a clash with another course', () => {
		useCourseUnitSelection({ course: course(2, [unit(9, 'exercise', 555)]) }).handleAddUnit(unit(9, 'exercise', 555))
		const { getSlotConflicts } = useCourseUnitSelection({ course: course(1, [early, overlapping]) })
		expect(getSlotConflicts(overlapping.slots[0]!).map(u => u.courseIdent)).toEqual(['C2'])
	})
})
