import type { ClashRule, ClassOption, Meeting, SolverVariable } from '@kreditozrouti/core/domain'
import type { CourseUnitType, MCPCourse } from '@kreditozrouti/types'
import { classOptions, solveWithDeadline, unitsConflict, weeklyClash } from '@kreditozrouti/core/domain'
import { describeMeetings } from '@mcp/Answers/Meetings'

/** Search blocks the event loop, so all pairs of one question share a limit and the whole timetable has another. */
const PAIRS_BUDGET_MS = 1000
const ALL_BUDGET_MS = 1000

/** Overlaps listed for one pair, and in the whole answer, so many courses do not make it unreadable. */
const OVERLAPS_PER_PAIR = 6
const OVERLAPS_IN_ANSWER = 30

function timedOptions(course: MCPCourse): [CourseUnitType, ClassOption[]][] {
	return [...classOptions(course)].map(([kind, options]) => [kind, options.filter(option => option.meetings.length > 0)])
}

/** Kinds of teaching without any published time; `all` when the course has no times whatsoever. */
export function kindsWithoutTimes(course: MCPCourse): CourseUnitType[] | 'all' {
	const kinds = timedOptions(course)
	if (kinds.every(([, options]) => options.length === 0)) return 'all'
	return kinds.filter(([, options]) => options.length === 0).map(([kind]) => kind)
}

/** What was not compared, because the data has no times for it. */
export function describeMissingTimes(courses: readonly MCPCourse[]): string[] {
	return courses.flatMap(course => {
		const missing = kindsWithoutTimes(course)
		if (missing === 'all') return `${course.ident} has no timetable in our data, so it was not checked. This does not mean it has no classes.`
		return missing.length > 0 ? `No time is published for the ${missing.join(' and ')} of ${course.ident}, so that part was not checked.` : []
	})
}

/** True when one class of every kind can be chosen for all the courses; null when the time ran out before it was clear. */
export function canCombine(courses: readonly MCPCourse[], budgetMs = ALL_BUDGET_MS, clash?: ClashRule): boolean | null {
	const variables = courses.flatMap(course =>
		timedOptions(course)
			.filter(([, options]) => options.length > 0)
			.map(([unitType, options]): SolverVariable => ({
				courseId: course.id,
				unitType,
				domain: options.map(option => ({ ...option, courseId: course.id }))
			}))
	)
	const { candidates, partial } = solveWithDeadline(variables, budgetMs, clash)
	if (candidates.length > 0) return true
	return partial ? null : false
}

function overlappingMeetings(a: ClassOption, b: ClassOption): [Meeting[], Meeting[]] | null {
	const ofA = a.meetings.filter(one => b.meetings.some(other => unitsConflict(one, other)))
	if (ofA.length === 0) return null
	return [ofA, b.meetings.filter(other => a.meetings.some(one => unitsConflict(one, other)))]
}

/** Two courses with classes at the same time, and whether other classes solve it. */
export interface PairAnswer {
	courses: [string, string]
	can_be_combined: boolean | null
	note?: string
	/** Not every overlap: enough of them to explain the answer. */
	overlaps?: { course: string; kind: CourseUnitType; unit_id: number; when: string[] }[][]
	overlaps_are_complete?: boolean
}

function findOverlaps(a: MCPCourse, b: MCPCourse): { overlaps: NonNullable<PairAnswer['overlaps']>; isComplete: boolean } {
	const overlaps: NonNullable<PairAnswer['overlaps']> = []
	const ofB = timedOptions(b).flatMap(([, options]) => options)
	for (const one of timedOptions(a).flatMap(([, options]) => options)) {
		for (const other of ofB) {
			const meetings = overlappingMeetings(one, other)
			if (!meetings) continue
			if (overlaps.length === OVERLAPS_PER_PAIR) return { overlaps, isComplete: false }
			overlaps.push([
				{ course: a.ident, kind: one.unitType, unit_id: one.unitId, when: describeMeetings(meetings[0]) },
				{ course: b.ident, kind: other.unitType, unit_id: other.unitId, when: describeMeetings(meetings[1]) }
			])
		}
	}
	return { overlaps, isComplete: true }
}

/** Compares two courses; null when none of their classes overlap. */
function comparePair(a: MCPCourse, b: MCPCourse, deadline: number): PairAnswer | null {
	if (Date.now() >= deadline)
		return { courses: [a.ident, b.ident], can_be_combined: null, note: 'Not compared: there are too many courses for one question.' }

	const { overlaps, isComplete } = findOverlaps(a, b)
	if (overlaps.length === 0) return null

	const combined = canCombine([a, b], deadline - Date.now())
	const isOnlyOnDates = combined === false && canCombine([a, b], deadline - Date.now(), weeklyClash) === true
	return {
		courses: [a.ident, b.ident],
		can_be_combined: combined,
		...(combined && { note: 'Can be combined by choosing other classes than the overlapping ones.' }),
		...(isOnlyOnDates && {
			note: 'The overlap is only on the single dates below, not every week. Whether missing them is possible is up to the teacher.'
		}),
		overlaps,
		overlaps_are_complete: isComplete
	}
}

/** Every two of the courses that have overlapping classes or could not be compared in time, the impossible pairs first, and the pairs that have none. */
export function comparePairs(courses: readonly MCPCourse[], budgetMs = PAIRS_BUDGET_MS): { overlapping: PairAnswer[]; free: string[] } {
	const deadline = Date.now() + budgetMs
	const pairs: PairAnswer[] = []
	const free: string[] = []
	for (const [index, a] of courses.entries()) {
		for (const b of courses.slice(index + 1)) {
			const answer = comparePair(a, b, deadline)
			if (answer) pairs.push(answer)
			else free.push(`${a.ident} + ${b.ident}`)
		}
	}

	let left = OVERLAPS_IN_ANSWER
	const overlapping = pairs
		.sort((a, b) => Number(a.can_be_combined ?? 0) - Number(b.can_be_combined ?? 0))
		.map(pair => {
			left -= pair.overlaps?.length ?? 0
			return left >= 0
				? pair
				: { courses: pair.courses, can_be_combined: pair.can_be_combined, ...(pair.can_be_combined === null && { note: pair.note }) }
		})
	return { overlapping, free }
}
