import type { CourseUnitDTO, CourseUnitSlotDTO, CourseWithRelationsDTO } from '@kreditozrouti/types'
import type { SelectedCourseUnit } from '@web/types'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useFiltersStore } from '@web/stores/filters.store'
import { useTimetableStore } from '@web/stores/timetable.store'

const { i18n } = vi.hoisted(() => ({ i18n: { i18n: { global: { t: (key: string) => key, locale: { value: 'cs' } } } } }))
vi.mock('@web/index', () => i18n)
vi.mock('@web/i18n', () => ({ ...i18n, default: i18n.i18n }))
vi.mock('@web/analytics', () => ({ default: { track: vi.fn() } }))

const summer = { semester: 'LS', year: 2026 } as const
const winter = { semester: 'ZS', year: 2026 } as const

const selected = (overrides: Partial<SelectedCourseUnit>): SelectedCourseUnit => ({
	courseId: 1,
	courseIdent: '4IT101',
	courseTitle: '',
	courseTitleCs: '',
	courseTitleEn: '',
	unitId: 1,
	unitType: 'lecture',
	slotId: 11,
	day: 'monday',
	timeFrom: 600,
	timeTo: 690,
	period: summer,
	...overrides
})

const slot = (overrides: Partial<CourseUnitSlotDTO>) =>
	({ id: 99, unit_id: 9, frequency: 'weekly', day: 'monday', date: null, time_from: 600, time_to: 690, location: null, ...overrides }) as CourseUnitSlotDTO

describe('timetable store', () => {
	beforeEach(() => {
		vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() })
		setActivePinia(createPinia())
	})

	it('asks the search about each class once, with the course it belongs to and a date the API can read', () => {
		const timetable = useTimetableStore()
		useFiltersStore().setPeriod(summer)
		timetable.loadUnits([
			selected({}),
			selected({ courseId: 2, slotId: 12, day: undefined, date: '5.4.2027' }),
			selected({ courseId: 3, slotId: 13, period: winter }),
			selected({ courseId: 4, slotId: 14, day: undefined, timeFrom: null as never, timeTo: null as never }),
			selected({ courseId: 5, slotId: 15, day: undefined }),
			selected({ courseId: 6, slotId: 16, period: { ...summer, year: 2025 } })
		])

		expect(timetable.selectedTimesForExclusion).toEqual([
			{ slot_id: 11, course_id: 1, day: 'monday', weeks: undefined, period: summer, time_from: 600, time_to: 690 },
			{ slot_id: 12, course_id: 2, date: '2027-04-05', period: summer, time_from: 600, time_to: 690 }
		])
	})

	it('compares a slot by its date, its semester and its weeks', () => {
		const timetable = useTimetableStore()
		timetable.loadUnits([selected({})])

		expect(timetable.getSlotConflicts(slot({}), summer)).toHaveLength(1)
		expect(timetable.getSlotConflicts(slot({}), winter)).toHaveLength(0)
		expect(timetable.getSlotConflicts(slot({ day: null, date: '05.04.2027' }), summer)).toHaveLength(1)
		expect(timetable.getSlotConflicts(slot({ day: null, date: '07.06.2027' }), summer)).toHaveLength(0)

		timetable.loadUnits([selected({ weeks: 'odd' })])
		expect(timetable.getSlotConflicts(slot({ frequency: 'even_week' }), summer)).toHaveLength(0)
	})

	it('reports no clash inside one unit that uses two rooms at once', () => {
		const timetable = useTimetableStore()
		timetable.loadUnits([selected({}), selected({ slotId: 12 })])
		expect(timetable.conflicts).toEqual([])
	})

	it('takes over that a class meets in odd weeks only, so that it leaves room for one in even weeks', () => {
		const timetable = useTimetableStore()
		const course = (id: number) => ({ id, ident: `C${id}`, year: 2026, semester: 'LS', units: [] }) as unknown as CourseWithRelationsDTO
		const add = (id: number, frequency: CourseUnitSlotDTO['frequency']) => {
			const meeting = slot({ id, unit_id: id, frequency, type: 'lecture' } as Partial<CourseUnitSlotDTO>)
			timetable.addUnit(course(id), { id, slots: [meeting] } as unknown as CourseUnitDTO, meeting)
		}
		add(1, 'odd_week')
		add(2, 'even_week')
		expect(timetable.selectedUnits.map(({ weeks }) => weeks)).toEqual(['odd', 'even'])
		expect(timetable.hasConflicts).toBe(false)
		add(3, 'weekly')
		expect(timetable.conflicts).toHaveLength(2)
	})
})
