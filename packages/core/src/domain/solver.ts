import type { ClassOption, Meeting } from './courseFit.js'
import type { CourseUnitType, Day, SolverConstraints } from '@kreditozrouti/types'
import { meetingsConflict } from './courseFit.js'
import { scheduledDay, unitsCampusConflict } from './timetable.js'

/** One class that could satisfy a (course, unitType) variable, with all its meetings. */
export interface SolverOption extends ClassOption {
	courseId: number
}

/**
 * A (course, unitType) pair the solver must assign exactly one class to. A course requiring lecture and seminar
 * contributes two variables.
 */
export interface SolverVariable {
	courseId: number
	unitType: CourseUnitType
	domain: SolverOption[]
}

/** A complete mapping from variable key (`${courseId}:${unitType}`) to the class chosen for it. */
export type SolverAssignment = Record<string, SolverOption>

/** Violation counts of the soft constraints plus the weighted total. */
export interface ScoreBreakdown {
	campusConflicts: number
	gapMinutes: number
	offPreferredDays: number
	longStudyBlocks: number
	total: number
}

/** Result of a deadline-bounded search. */
export interface SolveResult {
	candidates: SolverAssignment[]
	/** True when the time or the number of kept solutions ran out before every combination was tried. */
	partial: boolean
}

/** Weighted-sum scoring weights for scoreCandidate. Tunable starting values. */
export const DEFAULT_WEIGHTS = {
	campusConflict: 50,
	gapMinutePenalty: 0.5,
	offPreferredDay: 10,
	consecutiveBlockOverage: 5
} as const

// Search

/** Decides which overlaps rule a combination out. Travel between campuses never does, it only costs points. */
export type ClashRule = (a: SolverOption, b: SolverOption) => boolean

/** The usual rule: no overlap of any kind. */
export const anyClash: ClashRule = (a, b) => meetingsConflict(a.meetings, b.meetings)

/** Ignores overlaps on single dates: a student may miss one afternoon, but not a class every week. */
export const weeklyClash: ClashRule = (a, b) =>
	meetingsConflict(
		a.meetings.filter(meeting => !meeting.date),
		b.meetings.filter(meeting => !meeting.date)
	)

/** Remembers the answer for each pair, because the search asks about the same pairs thousands of times. */
export function rememberPairs<T extends boolean | string[]>(ask: (a: SolverOption, b: SolverOption) => T): (a: SolverOption, b: SolverOption) => T {
	const known = new WeakMap<SolverOption, WeakMap<SolverOption, T>>()
	return (a, b) => {
		let ofA = known.get(a)
		if (!ofA) known.set(a, (ofA = new WeakMap()))
		let answer = ofA.get(b)
		if (answer === undefined) ofA.set(b, (answer = ask(a, b)))
		return answer
	}
}

const campusClash = rememberPairs((a, b) => a.meetings.some(one => b.meetings.some(other => unitsCampusConflict(one, other))))

const keyOf = (variable: SolverVariable) => `${variable.courseId}:${variable.unitType}`

/** Solutions kept from one pass. A pass explores one corner of the search space, so more of them add little variety. */
const SOLUTIONS_PER_PASS = 40

/** Passes over differently ordered classes when one pass cannot see every combination. */
const MAX_PASSES = 12

/** Shuffles with a fixed seed, so the same basket always gives the same timetables. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
	const result = [...items]
	let state = (Math.imul(seed, 2_654_435_761) + 1) >>> 0
	for (let i = result.length - 1; i > 0; i--) {
		state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0
		const j = state % (i + 1)
		;[result[i], result[j]] = [result[j]!, result[i]!]
	}
	return result
}

/**
 * Finds clash-free combinations of one class per variable. Each step takes the variable with the fewest classes left
 * and drops the classes that clash with the choice from the others, so dead ends are seen early. When a pass stops at
 * its limit, further passes start from other corners.
 *
 * The deadline is read inside the recursion: blocking code cannot be cancelled from outside on one thread.
 */
export function solveWithDeadline(variables: SolverVariable[], budgetMs: number, clash: ClashRule = anyClash): SolveResult {
	const deadline = Date.now() + budgetMs
	const clashes = rememberPairs(clash)
	const found = new Map<string, SolverAssignment>()
	let hitDeadline = false
	// What all passes together may keep, one pass may keep too, and then the answer is known to be complete.
	const combinations = variables.reduce((product, { domain }) => product * domain.length, 1)
	const solutionsPerPass = combinations <= SOLUTIONS_PER_PASS * MAX_PASSES ? Infinity : SOLUTIONS_PER_PASS

	/** Returns true when the pass saw every combination. */
	function pass(start: SolverVariable[]): boolean {
		let left = solutionsPerPass

		function recurse(open: SolverVariable[], assignment: SolverAssignment): void {
			if (Date.now() > deadline) {
				hitDeadline = true
				return
			}
			if (open.length === 0) {
				left--
				const signature = Object.keys(assignment)
					.sort()
					.map(key => assignment[key]!.unitId)
					.join()
				found.set(signature, assignment)
				return
			}
			const variable = open.reduce((least, other) => (other.domain.length < least.domain.length ? other : least))
			const others = open.filter(other => other !== variable)
			for (const option of variable.domain) {
				if (hitDeadline || left <= 0) return
				const remaining = others.map(other => ({ ...other, domain: other.domain.filter(candidate => !clashes(option, candidate)) }))
				if (remaining.some(other => other.domain.length === 0)) continue
				recurse(remaining, { ...assignment, [keyOf(variable)]: option })
			}
		}

		if (start.every(variable => variable.domain.length > 0)) recurse(start, {})
		return left > 0 && !hitDeadline
	}

	const complete = pass(variables)
	for (let seed = 1; !complete && seed < MAX_PASSES && !hitDeadline; seed++) {
		pass(variables.map(variable => ({ ...variable, domain: shuffled(variable.domain, seed * 1000 + variable.courseId) })))
	}
	return { candidates: [...found.values()], partial: !complete }
}

/** Exchanges one class at a time for one that fits and scores better, until none does or the time is up. */
export function improveAssignment(
	assignment: SolverAssignment,
	variables: SolverVariable[],
	constraints: SolverConstraints,
	deadline: number,
	clash: ClashRule = anyClash
): SolverAssignment {
	let best = assignment
	let bestTotal = scoreCandidate(best, constraints).total
	let improved = true
	while (improved && bestTotal > 0) {
		improved = false
		for (const variable of variables) {
			const key = keyOf(variable)
			for (const option of variable.domain) {
				if (Date.now() > deadline) return best
				if (option === best[key]) continue
				if (Object.entries(best).some(([other, chosen]) => other !== key && clash(option, chosen))) continue
				const next = { ...best, [key]: option }
				const total = scoreCandidate(next, constraints).total
				if (total < bestTotal) {
					best = next
					bestTotal = total
					improved = true
				}
			}
		}
	}
	return best
}

// Scoring

/** Breaks up to this long belong to an uninterrupted run and do not count as a gap. */
const SHORT_BREAK_MINUTES = 15

function groupByDay(meetings: readonly Meeting[]): Meeting[][] {
	const days = new Map<Day, Meeting[]>()
	for (const meeting of meetings) {
		const day = scheduledDay(meeting)
		if (day) days.set(day, [...(days.get(day) ?? []), meeting])
	}
	return [...days.values()].map(day => day.sort((a, b) => a.timeFrom - b.timeFrom))
}

/**
 * Scores a complete assignment by its soft constraints. Gaps and long runs describe a usual week, so only weekly
 * classes count for them; a class on single dates still counts for travel and for days the student does not prefer.
 */
export function scoreCandidate(
	assignment: SolverAssignment,
	constraints: SolverConstraints,
	weights: typeof DEFAULT_WEIGHTS = DEFAULT_WEIGHTS
): ScoreBreakdown {
	const classes = Object.values(assignment)

	let campusConflicts = 0
	for (let i = 0; i < classes.length; i++) {
		for (let j = i + 1; j < classes.length; j++) {
			if (campusClash(classes[i]!, classes[j]!)) campusConflicts++
		}
	}

	const maxRun = constraints.max_consecutive_minutes || Infinity // eslint-disable-line @typescript-eslint/prefer-nullish-coalescing -- 0 means no limit
	let gapMinutes = 0
	let longStudyBlocks = 0
	let overlongHalfHours = 0
	for (const day of groupByDay(classes.flatMap(option => option.meetings.filter(meeting => !meeting.date)))) {
		let runStart = day[0]!.timeFrom
		let end = day[0]!.timeTo
		const closeRun = () => {
			const overlong = end - runStart - maxRun
			if (overlong <= 0) return
			longStudyBlocks++
			overlongHalfHours += Math.ceil(overlong / 30)
		}
		for (const meeting of day.slice(1)) {
			const gap = meeting.timeFrom - end
			if (gap > SHORT_BREAK_MINUTES) {
				gapMinutes += gap
				closeRun()
				runStart = meeting.timeFrom
			}
			end = Math.max(end, meeting.timeTo)
		}
		closeRun()
	}

	let offPreferredDays = 0
	const preferred = constraints.preferred_days ?? []
	if (preferred.length > 0) {
		for (const option of classes) {
			for (const day of new Set(option.meetings.map(scheduledDay))) if (day && !preferred.includes(day)) offPreferredDays++
		}
	}

	const total =
		campusConflicts * weights.campusConflict +
		gapMinutes * weights.gapMinutePenalty +
		offPreferredDays * weights.offPreferredDay +
		overlongHalfHours * weights.consecutiveBlockOverage

	return { campusConflicts, gapMinutes, offPreferredDays, longStudyBlocks, total }
}

// Diversity filter

/** When a class meets, whatever its room or lecturer. */
function timesOf(option: SolverOption | undefined): string {
	return (option?.meetings ?? [])
		.map(meeting => [meeting.date ?? meeting.day, meeting.weeks, meeting.timeFrom, meeting.timeTo].join())
		.sort()
		.join('|')
}

/** Number of classes that meet at another time in the two timetables. */
function timeDistance(a: SolverAssignment, b: SolverAssignment): number {
	const keys = new Set([...Object.keys(a), ...Object.keys(b)])
	return [...keys].filter(key => timesOf(a[key]) !== timesOf(b[key])).length
}

/**
 * Chooses at most `maxResults` timetables to compare. Those that differ in a sixth of the classes, at least in two of
 * them, come first; places left over go to timetables with a single class at another time. Expects the best candidate
 * first, prefers the better of two similar ones and returns them in the given order.
 */
export function diversityFilter(candidates: SolverAssignment[], maxResults = 5): SolverAssignment[] {
	const kept = new Set<SolverAssignment>()
	const keep = (minDistance: (classes: number) => number) => {
		for (const candidate of candidates) {
			if (kept.size >= maxResults) return
			const needed = minDistance(Object.keys(candidate).length)
			if ([...kept].every(other => timeDistance(other, candidate) >= needed)) kept.add(candidate)
		}
	}
	keep(classes => Math.max(2, Math.ceil(classes / 6)))
	keep(() => 1)
	return candidates.filter(candidate => kept.has(candidate))
}
