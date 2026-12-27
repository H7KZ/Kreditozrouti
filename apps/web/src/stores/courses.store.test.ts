// @vitest-environment jsdom
import type { CoursesFilter, CoursesResponseDTO } from '@kreditozrouti/types'
import type { SelectedCourseUnit } from '@web/types'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchCourses } from '@web/services/courseService'
import { useCoursesStore } from '@web/stores/courses.store'
import { useTimetableStore } from '@web/stores/timetable.store'

const { i18n } = vi.hoisted(() => ({ i18n: { i18n: { global: { t: (key: string) => key, locale: { value: 'cs' } } } } }))
vi.mock('@web/index', () => i18n)
vi.mock('@web/i18n', () => ({ ...i18n, default: i18n.i18n }))
vi.mock('@web/analytics', () => ({ default: { track: vi.fn() } }))
vi.mock('@web/services/courseService', () => ({ fetchCourses: vi.fn(), fetchStudologStats: vi.fn() }))

const answer = (ids: number[], total = ids.length, offset = 0) =>
	({ data: ids.map(id => ({ id, ident: `C${id}` })), facets: {}, meta: { limit: 50, offset, count: ids.length, total } }) as unknown as CoursesResponseDTO

const unit = (id: number, day = 'monday', types = ['lecture']) =>
	({
		courseId: id,
		courseIdent: `C${id}`,
		unitId: id,
		slotId: id,
		unitType: 'lecture',
		day,
		timeFrom: 555,
		timeTo: 645,
		snapshotAvailableTypes: types
	}) as unknown as SelectedCourseUnit

const request = vi.mocked(fetchCourses)
const lastQuery = () => request.mock.lastCall?.[0] as Partial<CoursesFilter>
const settle = () => new Promise(resolve => setTimeout(resolve))

/** The next answer comes when the test says so. */
function answerLater() {
	let resolve!: (value: CoursesResponseDTO) => void
	let reject!: (error: Error) => void
	request.mockReturnValueOnce(
		new Promise((...ends) => {
			;[resolve, reject] = ends
		})
	)
	return {
		send: (value: CoursesResponseDTO) => (resolve(value), settle()),
		fail: () => (reject(new Error('down')), settle())
	}
}

beforeEach(() => {
	localStorage.clear()
	setActivePinia(createPinia())
	request.mockReset().mockResolvedValue(answer([1, 2]))
	vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('the course list', () => {
	it('takes a question back once another one has replaced it', async () => {
		const courses = useCoursesStore()
		const older = answerLater()
		void courses.fetchCourses()
		const signal = request.mock.lastCall![1]!
		expect(signal.aborted).toBe(false)

		await courses.fetchCourses()
		expect(signal.aborted).toBe(true)
		expect(request.mock.lastCall![1]!.aborted).toBe(false)
		await older.fail()
		expect([courses.courses.length, courses.loading, courses.error]).toEqual([2, false, null])
	})

	it('asks nothing while it is closed, and for the present timetable once it is open again', async () => {
		const courses = useCoursesStore()
		const timetable = useTimetableStore()
		await courses.fetchCourses()
		courses.toggleHideConflictingCourses()
		await settle()
		request.mockClear()

		courses.closeList()
		timetable.loadUnits([unit(1)])
		await settle()
		expect(request).not.toHaveBeenCalled()

		await courses.fetchCourses()
		expect(lastQuery().exclude_times).toMatchObject([{ day: 'monday' }])
		timetable.loadUnits([unit(1, 'friday')])
		await settle()
		expect(lastQuery().exclude_times).toMatchObject([{ day: 'friday' }])
	})
})
