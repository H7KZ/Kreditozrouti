import type { Day, MCPCourse, MCPCourseUnit, OptimizeRequest } from '@kreditozrouti/types'
import OptimizerService from '@kreditozrouti/core/services/OptimizerService'
import { describe, expect, it } from 'vitest'

let nextId = 1

type Time = [when: Day | string, from: number, to: number]

function unit(type: 'lecture' | 'exercise', ...times: Time[]): MCPCourseUnit {
	const id = nextId++
	return {
		id,
		course_id: 0,
		lecturer: null,
		capacity: null,
		note: null,
		slots: times.map(([when, time_from, time_to]) => {
			const isDate = when.includes('.')
			return {
				id: nextId++,
				unit_id: id,
				type,
				frequency: isDate ? 'single' : 'weekly',
				date: isDate ? when : null,
				day: isDate ? null : (when as Day),
				time_from,
				time_to,
				location: null
			}
		})
	}
}

const course = (id: number, ident: string, ects: number, ...units: MCPCourseUnit[]) =>
	({ id, ident, title: ident, title_cs: ident, title_en: null, ects, semester: 'LS', year: 2026, units }) as unknown as MCPCourse

function run(courses: MCPCourse[], request: Partial<OptimizeRequest> = {}) {
	return OptimizerService.run(courses, { course_ids: courses.map(c => c.id), constraints: {}, mode: 'build', ...request })
}

const wednesday = { day: 'wednesday', time_from: 450, time_to: 1275 } as const

describe('OptimizerService', () => {
	it('places every meeting of a class and sees a clash with any of them', () => {
		const twiceAWeek = course(1, '2RO212', 3, unit('exercise', ['tuesday', 600, 690], ['monday', 870, 960]))
		const onMonday = course(2, '55F100', 3, unit('lecture', ['monday', 870, 960]))

		expect(run([twiceAWeek]).full_candidates[0].units).toHaveLength(2)
		expect(run([twiceAWeek, onMonday])).toMatchObject({ full_candidates: [], failure: 'clash' })
	})

	it('passes on the note of a class, for example that it is reserved for a group', () => {
		const reserved = { ...unit('exercise', ['monday', 600, 690], ['tuesday', 600, 690]), note: 'BBA only' }
		const units = run([course(1, '2AJ234', 3, unit('lecture', ['friday', 600, 690]), reserved)]).full_candidates[0].units

		expect(units.map(({ unitType, note }) => [unitType, note])).toEqual([
			['lecture', undefined],
			['exercise', 'BBA only'],
			['exercise', 'BBA only']
		])
	})

	it('gives a placed class all that the timetable shows of it', () => {
		const lecture = { ...unit('lecture', ['monday', 600, 690]), lecturer: 'Jan Novák' }
		lecture.slots[0] = { ...lecture.slots[0], frequency: 'odd_week', location: 'RB 211' }
		const exercise = unit('exercise', ['05.03.2027', 700, 790])

		const { units } = run([course(1, '4IT101', 5, lecture, exercise)]).full_candidates[0]
		const ofCourse = {
			courseId: 1,
			courseIdent: '4IT101',
			ects: 5,
			snapshotAvailableTypes: ['lecture', 'exercise'],
			period: { semester: 'LS', year: 2026 }
		}
		expect(units).toMatchObject([
			{ ...ofCourse, unitId: lecture.id, day: 'monday', weeks: 'odd', timeFrom: 600, timeTo: 690, location: 'RB 211', lecturer: 'Jan Novák' },
			{ ...ofCourse, unitId: exercise.id, date: '05.03.2027', timeFrom: 700, timeTo: 790 }
		])
	})

	it('names courses without published times and never offers an empty timetable', () => {
		const untimed = course(1, '4SA111', 6)
		const timed = course(2, '4IT101', 5, unit('lecture', ['monday', 600, 690]))

		expect(run([untimed])).toMatchObject({ full_candidates: [], failure: 'nothing_to_place', credits: 0 })

		const both = run([untimed, timed])
		expect(both.unscheduled_courses.map(c => c.course_ident)).toEqual(['4SA111'])
		expect(both.credits).toBe(5)
		expect(both.full_candidates[0].units.map(u => u.courseIdent)).toEqual(['4IT101'])
	})

	it('keeps blocked times free of classes on single dates too', () => {
		const onDates = course(1, '4IT528', 3, unit('lecture', ['03.03.2027', 555, 1065], ['10.03.2027', 555, 1065]))
		const result = run([onDates], { constraints: { blackout_windows: [wednesday] } })

		expect(result).toMatchObject({ full_candidates: [], failure: 'blocked_times' })
		expect(result.blocked_courses.map(c => c.course_ident)).toEqual(['4IT528'])
	})

	it('chooses the class outside the blocked times when there is one', () => {
		const choice = course(1, '4IT101', 5, unit('lecture', ['wednesday', 600, 690]), unit('lecture', ['friday', 600, 690]))
		const [candidate] = run([choice], { constraints: { blackout_windows: [wednesday] } }).full_candidates
		expect(candidate.units.map(u => u.day)).toEqual(['friday'])
	})

	it('says that the credits are the problem, not a clash', () => {
		const small = course(1, '4IT101', 5, unit('lecture', ['monday', 600, 690]))
		const other = course(2, '4IT102', 5, unit('lecture', ['friday', 600, 690]))

		expect(run([small, other], { constraints: { credit_min: 20 } }).failure).toBe('credits_too_low')

		const tooMany = run([small, other], { constraints: { credit_max: 6 } })
		expect(tooMany.failure).toBe('credits_too_high')
		expect(tooMany.removal_candidates.map(c => c.dropped_course.course_ident).sort()).toEqual(['4IT101', '4IT102'])
	})

	it('accepts a basket with exactly the credits of either limit', () => {
		const basket = [course(1, '4IT101', 5, unit('lecture', ['monday', 600, 690])), course(2, '4IT102', 5, unit('lecture', ['friday', 600, 690]))]
		const result = run(basket, { constraints: { credit_min: 10, credit_max: 10 } })
		expect(result.failure).toBeNull()
		expect(result.full_candidates).toHaveLength(1)
	})

	it('offers first to drop the course whose absence leaves the best week', () => {
		const early = course(1, 'EARLY', 5, unit('lecture', ['monday', 480, 570]))
		const next = course(2, 'NEXT', 5, unit('lecture', ['monday', 570, 660]))
		const late = course(3, 'LATE', 5, unit('lecture', ['monday', 900, 990]))

		const { removal_candidates } = run([early, next, late], { constraints: { credit_max: 10 } })
		expect(removal_candidates.map(({ dropped_course, score }) => [dropped_course.course_ident, score.gap_minutes])).toEqual([
			['LATE', 0],
			['EARLY', 240],
			['NEXT', 330]
		])
	})

	it('counts the clash of two courses on a date once, whichever of their classes meet', () => {
		// The kind with more classes is placed last, so the courses come in both orders.
		const parallel = () => unit('exercise', ['friday', 700, 790])
		const weekly = course(1, '4IT101', 5, unit('lecture', ['friday', 600, 690]), parallel(), parallel())
		const block = course(2, '2OP855', 3, unit('lecture', ['05.03.2027', 600, 690]), unit('exercise', ['05.03.2027', 700, 790]))

		const clashes = run([weekly, block]).near_candidates[0].date_clashes
		expect(clashes.map(({ date, course_idents }) => [date, ...course_idents.toSorted()])).toEqual([['05.03.2027', '2OP855', '4IT101']])
	})

	it('offers a timetable that clashes only on a date, with the date', () => {
		const everyFriday = course(1, '4IT101', 5, unit('lecture', ['friday', 960, 1050]))
		const oneFriday = course(2, '2OP855', 3, unit('lecture', ['05.03.2027', 960, 1155]))
		const result = run([everyFriday, oneFriday])

		expect(result.full_candidates).toEqual([])
		expect(result.near_candidates[0].date_clashes).toEqual([{ date: '05.03.2027', course_idents: ['4IT101', '2OP855'] }])
	})

	it('stays within its time for a large basket of classes on single dates, and repeats no timetable', () => {
		const date = (day: number) => `${String((day % 28) + 1).padStart(2, '0')}.03.2027`
		const courses = Array.from({ length: 24 }, (_, i) =>
			course(
				i + 1,
				`C${i}`,
				3,
				...[0, 1, 2].map(k => unit('lecture', ...Array.from({ length: 12 }, (_, d): Time => [date(d * 2 + i + k), 540 + k * 90, 700 + k * 90])))
			)
		)
		const start = performance.now()
		const { near_candidates } = run(courses)
		expect(performance.now() - start).toBeLessThan(5000)

		const signatures = near_candidates.map(({ units }) => [...new Set(units.map(u => u.unitId))].sort().join())
		expect(near_candidates.length).toBeGreaterThan(0)
		expect(new Set(signatures).size).toBe(signatures.length)
	})

	it('offers every day of the only class that can be chosen, and parallels at one time once', () => {
		const exercises = (['thursday', 'friday', 'tuesday', 'tuesday'] as const).map(day => unit('exercise', [day, 555, 645]))
		const demography = course(1, '4DM302', 5, unit('lecture', ['monday', 765, 855]), ...exercises)
		const surveys = course(2, '4ES530', 3, unit('lecture', ['24.02.2027', 870, 960], ['17.03.2027', 870, 1065]))
		const { full_candidates } = run([demography, surveys])
		const days = full_candidates.map(({ units }) => units.find(({ unitType }) => unitType === 'exercise')?.day)
		expect(days.sort()).toEqual(['friday', 'thursday', 'tuesday'])
	})

	it('uses a locked unit and refuses one that is not in the basket', () => {
		const early = unit('lecture', ['monday', 600, 690])
		const late = unit('lecture', ['friday', 600, 690])
		const choice = course(1, '4IT101', 5, early, late)

		expect(run([choice], { locked_unit_ids: [late.id] }).full_candidates.map(c => c.units[0].unitId)).toEqual([late.id])
		expect(() => run([choice], { locked_unit_ids: [999_999] })).toThrow('999999')
	})

	it('finds the week without gaps among far more combinations than it keeps', () => {
		// Every course is taught at ten times; only one time each builds one block without a gap.
		const days: Day[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday']
		const times: Time[] = days.flatMap((day): Time[] => [
			[day, 450, 540],
			[day, 720, 810]
		])
		const courses = Array.from({ length: 8 }, (_, i) =>
			course(i + 1, `4IT10${i}`, 5, ...times.map(time => unit('lecture', time)), unit('lecture', ['monday', 540 + i * 90, 630 + i * 90]))
		)
		const result = run(courses)
		expect(result.full_candidates[0].score.gap_minutes).toBe(0)
		// Not everything was tried, but nothing can be better than a week without a fault.
		expect(result.full_candidates[0].score.total).toBe(0)
		expect(result.partial).toBe(false)

		const withWish = run(courses, { constraints: { preferred_days: ['saturday'] } })
		expect(withWish.full_candidates[0].score.total).toBeGreaterThan(0)
		expect(withWish.partial).toBe(true)
	})

	describe('explore', () => {
		const basket = course(1, '4IT101', 5, unit('lecture', ['monday', 600, 690]))
		const explore = (courses: MCPCourse[], constraints = {}) =>
			run([basket, ...courses], { mode: 'explore', course_ids: [1], explore_course_ids: courses.map(c => c.id), constraints })

		it('claims a fit only for courses with published times', () => {
			const result = explore([
				course(2, '11F301', 3),
				course(3, '4EK153', 3, unit('lecture', ['monday', 630, 720])),
				course(4, '4IT107', 3, unit('lecture', ['friday', 600, 690]))
			])
			expect(result.explore_results?.map(r => [r.course_ident, r.best_candidate !== null])).toEqual([
				['4IT107', true],
				['4EK153', false]
			])
			expect(result.unscheduled_courses.map(c => c.course_ident)).toEqual(['11F301'])
		})

		it('does not ask a growing basket for the lower credit limit', () => {
			const result = explore([course(2, '4IT107', 3, unit('lecture', ['friday', 600, 690]))], { credit_min: 30 })
			expect(result.explore_results?.[0].best_candidate).not.toBeNull()
		})

		it('says so when the basket already fails on its own', () => {
			const clashing = course(5, '4DM201', 5, unit('lecture', ['monday', 600, 690]))
			const more = course(2, '4IT107', 3, unit('lecture', ['friday', 600, 690]))
			const result = run([basket, clashing, more], { mode: 'explore', course_ids: [1, 5], explore_course_ids: [2] })
			expect(result).toMatchObject({ failure: 'clash', explore_results: [] })
		})
	})
})
