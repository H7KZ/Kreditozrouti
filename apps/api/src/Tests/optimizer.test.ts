import type { Meeting, ScoreBreakdown, SolverAssignment, SolverOption, SolverVariable } from '@kreditozrouti/core/domain'
import type { CourseUnitType, Day, SolverConstraints } from '@kreditozrouti/types'
import { DEFAULT_WEIGHTS, diversityFilter, scoreCandidate, solveWithDeadline } from '@kreditozrouti/core/domain'
import { describe, expect, it } from 'vitest'

/** A class with one meeting; the meeting fields can be given directly. */
function slot({ courseId = 1, unitType = 'lecture', ...meeting }: Partial<Meeting> & { courseId?: number; unitType?: CourseUnitType } = {}): SolverOption {
	const unitId = meeting.unitId ?? 1
	return {
		courseId,
		unitType,
		unitId,
		meetings: [{ day: 'monday', timeFrom: 480, timeTo: 560, location: 'RB.101', slotId: 1, ...meeting, unitId }]
	}
}

describe('solveWithDeadline', () => {
	it('returns at least one complete assignment for a 2-variable problem with non-overlapping domains', () => {
		const variables: SolverVariable[] = [
			{
				courseId: 1,
				unitType: 'lecture',
				domain: [slot({ courseId: 1, unitId: 1, slotId: 1, day: 'monday', timeFrom: 480, timeTo: 560 })]
			},
			{
				courseId: 2,
				unitType: 'lecture',
				domain: [slot({ courseId: 2, unitId: 2, slotId: 2, day: 'tuesday', timeFrom: 480, timeTo: 560 })]
			}
		]

		const result = solveWithDeadline(variables, 1000)

		expect(result.candidates.length).toBeGreaterThanOrEqual(1)
		expect(result.partial).toBe(false)
		const candidate = result.candidates[0]
		expect(candidate['1:lecture']).toBeDefined()
		expect(candidate['2:lecture']).toBeDefined()
	})

	it('returns ZERO candidates when the only domain options hard-overlap on the same day/time', () => {
		const variables: SolverVariable[] = [
			{
				courseId: 1,
				unitType: 'lecture',
				domain: [slot({ courseId: 1, unitId: 1, slotId: 1, day: 'monday', timeFrom: 480, timeTo: 560, location: 'RB.101' })]
			},
			{
				courseId: 2,
				unitType: 'lecture',
				domain: [slot({ courseId: 2, unitId: 2, slotId: 2, day: 'monday', timeFrom: 500, timeTo: 580, location: 'RB.102' })]
			}
		]

		const result = solveWithDeadline(variables, 1000)

		expect(result.candidates).toEqual([])
	})

	it('still returns a complete candidate when the only schedule has a campus conflict (no time overlap)', () => {
		// JM (jizni-mesto) 480-540, RB (zizkov) 550-620 -> gap = 10min < 40min threshold, different campuses, no time overlap
		const variables: SolverVariable[] = [
			{
				courseId: 1,
				unitType: 'lecture',
				domain: [slot({ courseId: 1, unitId: 1, slotId: 1, day: 'monday', timeFrom: 480, timeTo: 540, location: 'JM.101' })]
			},
			{
				courseId: 2,
				unitType: 'lecture',
				domain: [slot({ courseId: 2, unitId: 2, slotId: 2, day: 'monday', timeFrom: 550, timeTo: 620, location: 'RB.101' })]
			}
		]

		const result = solveWithDeadline(variables, 1000)

		expect(result.candidates.length).toBe(1)
		const constraints: SolverConstraints = {}
		const breakdown = scoreCandidate(result.candidates[0], constraints)
		expect(breakdown.campusConflicts).toBeGreaterThanOrEqual(1)
	})

	it('sets partial:true and returns promptly given an already-past deadline, even with domain options available (does not hang)', () => {
		// Budget is deliberately negative so `deadline = Date.now() + budgetMs` is already in the
		// past before recursion starts - this is the "deadline already in the past" branch of the
		// in-recursion guard. (A literal `budgetMs: 0` is not a reliable trigger here: a trivial
		// 2-variable/2-option search can complete in under 1ms, i.e. before Date.now() ticks past
		// `deadline = Date.now() + 0`, which would make the assertion flaky rather than deterministic.)
		const variables: SolverVariable[] = [
			{
				courseId: 1,
				unitType: 'lecture',
				domain: [
					slot({ courseId: 1, unitId: 1, slotId: 1, day: 'monday', timeFrom: 480, timeTo: 540 }),
					slot({ courseId: 1, unitId: 2, slotId: 2, day: 'tuesday', timeFrom: 480, timeTo: 540 })
				]
			},
			{
				courseId: 2,
				unitType: 'lecture',
				domain: [
					slot({ courseId: 2, unitId: 3, slotId: 3, day: 'wednesday', timeFrom: 480, timeTo: 540 }),
					slot({ courseId: 2, unitId: 4, slotId: 4, day: 'thursday', timeFrom: 480, timeTo: 540 })
				]
			}
		]

		const start = Date.now()
		const result = solveWithDeadline(variables, -1)
		const elapsedMs = Date.now() - start

		expect(result.partial).toBe(true)
		expect(elapsedMs).toBeLessThan(1000)
	})

	it('finds every timetable of a small basket and says so, but not of a large one', () => {
		const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as const
		const basket = (courses: number): SolverVariable[] =>
			Array.from({ length: courses }, (_, course) => ({
				courseId: course,
				unitType: 'lecture',
				domain: Array.from({ length: 4 }, (_, i) =>
					slot({
						courseId: course,
						unitId: course * 10 + i,
						slotId: course * 10 + i,
						day: days[course],
						timeFrom: 480 + i * 100,
						timeTo: 570 + i * 100
					})
				)
			}))

		const small = solveWithDeadline(basket(3), 5000)
		expect(small.candidates).toHaveLength(64)
		expect(small.partial).toBe(false)

		const large = solveWithDeadline(basket(5), 5000)
		expect(large.partial).toBe(true)
		expect(large.candidates.length).toBeLessThanOrEqual(480)
	})

	it('sets partial:true when given a deadline already in the past', () => {
		const variables: SolverVariable[] = [
			{
				courseId: 1,
				unitType: 'lecture',
				domain: [slot({ courseId: 1, unitId: 1, slotId: 1 })]
			}
		]

		// Negative budget => deadline = Date.now() - N, already in the past
		const result = solveWithDeadline(variables, -1000)

		expect(result.partial).toBe(true)
	})
})

describe('scoreCandidate', () => {
	it('returns total === 0 and all-zero breakdown for a schedule with no soft-constraint violations', () => {
		const assignment: SolverAssignment = {
			'1:lecture': slot({ courseId: 1, unitId: 1, slotId: 1, day: 'monday', timeFrom: 480, timeTo: 560, location: 'RB.101' }),
			'2:lecture': slot({ courseId: 2, unitId: 2, slotId: 2, day: 'monday', timeFrom: 560, timeTo: 640, location: 'RB.102' })
		}
		const constraints: SolverConstraints = {}

		const breakdown: ScoreBreakdown = scoreCandidate(assignment, constraints)

		expect(breakdown).toEqual({
			campusConflicts: 0,
			gapMinutes: 0,
			offPreferredDays: 0,
			longStudyBlocks: 0,
			total: 0
		})
	})

	it('campus term equals campusConflicts * DEFAULT_WEIGHTS.campusConflict for a known 1-campus-conflict schedule', () => {
		const assignment: SolverAssignment = {
			'1:lecture': slot({ courseId: 1, unitId: 1, slotId: 1, day: 'monday', timeFrom: 480, timeTo: 540, location: 'JM.101' }),
			'2:lecture': slot({ courseId: 2, unitId: 2, slotId: 2, day: 'monday', timeFrom: 550, timeTo: 620, location: 'RB.101' })
		}
		const constraints: SolverConstraints = {}

		const breakdown = scoreCandidate(assignment, constraints)

		expect(breakdown.campusConflicts).toBe(1)
		expect(breakdown.campusConflicts * DEFAULT_WEIGHTS.campusConflict).toBeLessThanOrEqual(breakdown.total)
		expect(breakdown.campusConflicts * DEFAULT_WEIGHTS.campusConflict).toBe(1 * DEFAULT_WEIGHTS.campusConflict)
	})

	it.each([
		['exactly as long as allowed', 180, 0],
		['a minute longer', 179, 1]
	])('judges a run of classes %s', (_case, max_consecutive_minutes, longStudyBlocks) => {
		const assignment: SolverAssignment = {
			'1:lecture': slot({ courseId: 1, unitId: 1, slotId: 1, timeFrom: 480, timeTo: 570 }),
			// A short break belongs to the run.
			'2:lecture': slot({ courseId: 2, unitId: 2, slotId: 2, timeFrom: 580, timeTo: 660 })
		}
		expect(scoreCandidate(assignment, { max_consecutive_minutes })).toMatchObject({
			longStudyBlocks,
			total: longStudyBlocks * DEFAULT_WEIGHTS.consecutiveBlockOverage
		})
	})
})

describe('diversityFilter', () => {
	it('prefers a timetable that differs in two classes and gives a free place to one that differs in one', () => {
		const a: SolverAssignment = {
			'1:lecture': slot({ courseId: 1, unitId: 1, slotId: 1 }),
			'2:lecture': slot({ courseId: 2, unitId: 2, slotId: 2, day: 'tuesday' })
		}
		const oneOther: SolverAssignment = {
			'1:lecture': slot({ courseId: 1, unitId: 1, slotId: 1 }),
			'2:lecture': slot({ courseId: 2, unitId: 3, slotId: 3, day: 'wednesday' })
		}
		const b: SolverAssignment = {
			'1:lecture': slot({ courseId: 1, unitId: 4, slotId: 4, day: 'thursday' }),
			'2:lecture': slot({ courseId: 2, unitId: 5, slotId: 5, day: 'friday' })
		}

		expect(diversityFilter([a, oneOther, b], 2)).toEqual([a, b])
		expect(diversityFilter([a, oneOther, b], 5)).toEqual([a, oneOther, b])
	})

	it('returns at most maxResults even when given more than that many distinct candidates', () => {
		const candidates: SolverAssignment[] = Array.from({ length: 8 }, (_, i) => ({
			'1:lecture': slot({ courseId: 1, unitId: i + 1, slotId: i + 1, timeFrom: 480 + i * 90, timeTo: 570 + i * 90 })
		}))

		expect(diversityFilter(candidates, 5)).toHaveLength(5)
	})

	it('treats parallels at the same time as one timetable', () => {
		const room = (unitId: number, location: string): SolverAssignment => ({ '1:lecture': slot({ unitId, slotId: unitId, location }) })
		expect(diversityFilter([room(1, 'RB 101'), room(2, 'RB 102')], 5)).toHaveLength(1)
	})
})

describe('performance at realistic scale', () => {
	const DAYS: Day[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday']
	// Six 90-minute slots per day, back-to-back, 08:00-17:00 -> 30 day/time buckets total.
	const HOUR_SLOTS = [480, 570, 660, 750, 840, 930]
	const BUCKET_COUNT = DAYS.length * HOUR_SLOTS.length

	let nextUnitId = 1

	/**
	 * Builds one variable's 3-slot domain starting at `homeBucket` and spanning
	 * `homeBucket, homeBucket+1, homeBucket+2` (mod BUCKET_COUNT). Consecutive
	 * courses' home buckets are only 2 apart (see buildSyntheticVariables), so
	 * each course's domain window overlaps its neighbors' by one bucket -- real
	 * hard-overlap pruning work -- while still leaving enough of the 30-bucket
	 * space for complete, conflict-free assignments to exist and be found well
	 * within budget (this is NOT a trivial all-conflict-free fixture).
	 */
	function buildSyntheticVariable(courseId: number, unitType: CourseUnitType, homeBucket: number): SolverVariable {
		const domain: SolverOption[] = [0, 1, 2].map(offset => {
			const bucket = (homeBucket + offset) % BUCKET_COUNT
			const day = DAYS[Math.floor(bucket / HOUR_SLOTS.length)]
			const timeFrom = HOUR_SLOTS[bucket % HOUR_SLOTS.length]
			// Alternate campuses so some domain choices carry a soft campus conflict, exercising
			// scoring without making the whole pool trivially single-campus.
			const location = (courseId + offset) % 2 === 0 ? 'JM.101' : 'RB.101'
			const slotId = courseId * 1000 + (unitType === 'lecture' ? 0 : 500) + offset
			return slot({ day, timeFrom, timeTo: timeFrom + 90, location, unitId: nextUnitId++, slotId, courseId, unitType })
		})
		return { courseId, unitType, domain }
	}

	function buildSyntheticVariables(): SolverVariable[] {
		const variables: SolverVariable[] = []
		let bucketCursor = 0
		for (let courseId = 1; courseId <= 20; courseId++) {
			variables.push(buildSyntheticVariable(courseId, 'lecture', bucketCursor))
			bucketCursor = (bucketCursor + 2) % BUCKET_COUNT
			// Half the courses also require a seminar unit, giving a realistic 1-2 unit-types-per-course mix.
			if (courseId % 2 === 0) {
				variables.push(buildSyntheticVariable(courseId, 'seminar', bucketCursor))
				bucketCursor = (bucketCursor + 2) % BUCKET_COUNT
			}
		}
		return variables
	}

	it('solves a 20-course x up to 2-unit-type x 3-slot pool well before the deadline', () => {
		const variables = buildSyntheticVariables()

		const start = Date.now()
		const result = solveWithDeadline(variables, 4500)
		const elapsedMs = Date.now() - start

		expect(elapsedMs).toBeLessThan(4000)
		expect(result.candidates.length).toBeGreaterThan(0)
	})
})
