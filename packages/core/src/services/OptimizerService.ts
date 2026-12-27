import type { ClashRule, SolverAssignment, SolverOption, SolverVariable } from '../domain/solver.js'
import type {
	Database,
	ExploreResultDTO,
	MCPCourse,
	NearCandidateDTO,
	OptimizeFailure,
	OptimizerCandidateDTO,
	OptimizerCourseRef,
	OptimizeRequest,
	OptimizeResponseDTO,
	RemovalCandidateDTO,
	SelectedCourseUnitDTO,
	SolverConstraints
} from '@kreditozrouti/types'
import type { Kysely } from 'kysely'
import { classOptions, meetingsInBlockedTime, placeableKinds } from '../domain/courseFit.js'
import { MAX_EXPLORE_POOL_SIZE, MAX_POOL_SIZE } from '../domain/optimizer.js'
import { anyClash, diversityFilter, improveAssignment, rememberPairs, scoreCandidate, solveWithDeadline, weeklyClash } from '../domain/solver.js'
import { unitsConflict } from '../domain/timetable.js'
import CourseService from './CourseService.js'

/** The solver blocks the event loop, so one request may use this much of it for each of its two parts. */
const SOLVER_BUDGET_MS = 1500
const EXPLORE_BUDGET_MS = 2500
const MAX_CANDIDATES = 5

/** Found timetables that are worth improving further; the rest rarely overtake them. */
const IMPROVED_CANDIDATES = 12

/** Courses split by whether they can be put into a timetable at all, and what the blocked times leave of them. */
interface Pool {
	courses: Map<number, MCPCourse>
	variables: SolverVariable[]
	unscheduled: MCPCourse[]
	blocked: MCPCourse[]
}

function toRef(course: MCPCourse): OptimizerCourseRef {
	return {
		course_id: course.id,
		course_ident: course.ident,
		course_title: course.title ?? course.title_en ?? course.title_cs ?? course.ident,
		course_title_cs: course.title_cs ?? course.title ?? '',
		course_title_en: course.title_en ?? course.title ?? ''
	}
}

/** Builds one variable per course and kind of teaching. A course counts as unscheduled when a kind has no published time. */
function buildPool(courses: MCPCourse[], constraints: SolverConstraints, lockedUnitIds: readonly number[] = []): Pool {
	const pool: Pool = { courses: new Map(courses.map(course => [course.id, course])), variables: [], unscheduled: [], blocked: [] }

	for (const course of courses) {
		const kinds = placeableKinds(course)
		if (!kinds) {
			pool.unscheduled.push(course)
			continue
		}

		const variables = kinds.map(([unitType, options]): SolverVariable => {
			const timed = options.map((option): SolverOption => ({ ...option, courseId: course.id }))
			const locked = timed.filter(option => lockedUnitIds.includes(option.unitId))
			return {
				courseId: course.id,
				unitType,
				domain: (locked.length > 0 ? locked : timed).filter(option => meetingsInBlockedTime(option, constraints.blackout_windows).length === 0)
			}
		})
		pool.variables.push(...variables)
		if (variables.some(variable => variable.domain.length === 0)) pool.blocked.push(course)
	}
	return pool
}

function creditsOf(pool: Pool): number {
	const placeable = new Set(pool.variables.map(variable => variable.courseId))
	return [...placeable].reduce((sum, id) => sum + (pool.courses.get(id)?.ects ?? 0), 0)
}

function creditFailure(credits: number, { credit_min, credit_max }: SolverConstraints): OptimizeFailure | null {
	if (credit_min != null && credits < credit_min) return 'credits_too_low'
	if (credit_max != null && credits > credit_max) return 'credits_too_high'
	return null
}

function toUnits(assignment: SolverAssignment, courses: Map<number, MCPCourse>): SelectedCourseUnitDTO[] {
	return Object.values(assignment).flatMap(option => {
		const course = courses.get(option.courseId)!
		const unit = course.units.find(({ id }) => id === option.unitId)
		return option.meetings.map(meeting => ({
			courseId: course.id,
			courseIdent: course.ident,
			courseTitle: course.title ?? course.title_en ?? course.title_cs ?? '',
			courseTitleCs: course.title_cs ?? course.title ?? '',
			courseTitleEn: course.title_en ?? course.title ?? '',
			unitId: option.unitId,
			unitType: option.unitType,
			slotId: meeting.slotId,
			day: meeting.day,
			date: meeting.date,
			weeks: meeting.weeks,
			timeFrom: meeting.timeFrom,
			timeTo: meeting.timeTo,
			location: meeting.location,
			lecturer: unit?.lecturer ?? undefined,
			note: unit?.note ?? undefined,
			ects: course.ects ?? undefined,
			snapshotAvailableTypes: [...classOptions(course).keys()],
			period: meeting.period
		}))
	})
}

function toCandidate(assignment: SolverAssignment, pool: Pool, constraints: SolverConstraints): OptimizerCandidateDTO {
	const score = scoreCandidate(assignment, constraints)
	return {
		units: toUnits(assignment, pool.courses),
		score: {
			campus_conflicts: score.campusConflicts,
			gap_minutes: score.gapMinutes,
			off_preferred_days: score.offPreferredDays,
			long_study_blocks: score.longStudyBlocks,
			total: score.total
		}
	}
}

/** Finds, improves and ranks the timetables of the given variables, best first. */
function rank(
	variables: SolverVariable[],
	constraints: SolverConstraints,
	budgetMs: number,
	rule: ClashRule = anyClash
): { assignments: SolverAssignment[]; partial: boolean } {
	const deadline = Date.now() + budgetMs
	const clash = rememberPairs(rule)
	const { candidates, partial } = solveWithDeadline(variables, budgetMs / 2, clash)
	const byScore = (assignments: SolverAssignment[]) =>
		assignments
			.map(assignment => ({ assignment, total: scoreCandidate(assignment, constraints).total }))
			.sort((a, b) => a.total - b.total)
			.map(({ assignment }) => assignment)

	const ranked = byScore(candidates)
	if (!partial) return { assignments: ranked, partial }

	const improved = ranked.slice(0, IMPROVED_CANDIDATES).map(assignment => improveAssignment(assignment, variables, constraints, deadline, clash))
	return { assignments: byScore([...new Set([...improved, ...ranked])]), partial }
}

/** Dates on which two classes overlap, each once. */
function datesOfClash(a: SolverOption, b: SolverOption): string[] {
	const dates = a.meetings.flatMap(one =>
		b.meetings.filter(other => (one.date ?? other.date) && unitsConflict(one, other)).map(other => (one.date ?? other.date)!)
	)
	return [...new Set(dates)]
}

function dateClashes(
	assignment: SolverAssignment,
	courses: Map<number, MCPCourse>,
	datesOf: (a: SolverOption, b: SolverOption) => string[]
): NearCandidateDTO['date_clashes'] {
	const classes = Object.values(assignment)
	const clashes = classes.flatMap((a, index) =>
		classes
			.slice(index + 1)
			.flatMap(b =>
				datesOf(a, b).map(date => ({ date, course_idents: [courses.get(a.courseId)!.ident, courses.get(b.courseId)!.ident] as [string, string] }))
			)
	)
	// Several classes of the same two courses can meet on one date, in either order.
	return [...new Map(clashes.map(clash => [[clash.date, ...[...clash.course_idents].sort()].join(), clash])).values()]
}

/** Whether the timetables with one course left out are looked for beside full ones, or only when there is no full one. */
export type RemovalSearch = 'always' | 'without_full'

/** The request asks for classes that none of its courses has. */
export class UnknownUnitsError extends Error {}

/**
 * Runs the timetable optimizer: places whole classes of the requested courses, reports what stands in the way when they
 * do not fit together, or tries further courses one at a time. Used by the API's optimize controller and the MCP tools.
 */
export default class OptimizerService {
	/** Loads the courses of the request and answers the page, which shows what leaving one course out would bring in any case. */
	static async optimize(db: Kysely<Database>, request: OptimizeRequest): Promise<OptimizeResponseDTO> {
		const courseIds = request.course_ids.slice(0, MAX_POOL_SIZE)
		const exploreIds = request.mode === 'explore' ? (request.explore_course_ids ?? []).slice(0, MAX_EXPLORE_POOL_SIZE) : []
		const allIds = [...new Set([...courseIds, ...exploreIds])]
		const { courses } = await CourseService.getWithRelations(db, { ids: allIds }, allIds.length, 0)
		return {
			...OptimizerService.run(courses, { ...request, course_ids: courseIds, explore_course_ids: exploreIds }, 'always'),
			pool_truncated: request.course_ids.length > MAX_POOL_SIZE
		}
	}

	/** The optimizer on courses that are already loaded. */
	static run(courses: MCPCourse[], request: OptimizeRequest, removals: RemovalSearch = 'without_full'): OptimizeResponseDTO {
		const { constraints, locked_unit_ids: lockedUnitIds = [] } = request
		const unknownLocks = lockedUnitIds.filter(id => !courses.some(course => course.units.some(unit => unit.id === id)))
		if (unknownLocks.length > 0) throw new UnknownUnitsError(`Locked units do not belong to the requested courses: ${unknownLocks.join(', ')}`)

		const pool = buildPool(
			courses.filter(course => request.course_ids.includes(course.id)),
			constraints,
			lockedUnitIds
		)
		const response: OptimizeResponseDTO = {
			full_candidates: [],
			removal_candidates: [],
			near_candidates: [],
			failure: null,
			unscheduled_courses: pool.unscheduled.map(toRef),
			blocked_courses: pool.blocked.map(toRef),
			credits: creditsOf(pool),
			partial: false,
			pool_truncated: false
		}
		if (request.mode === 'explore') {
			const tried = courses.filter(course => request.explore_course_ids?.includes(course.id) && !request.course_ids.includes(course.id))
			return OptimizerService.explore(pool, tried, constraints, response)
		}
		return OptimizerService.build(pool, constraints, response, removals)
	}

	private static build(pool: Pool, constraints: SolverConstraints, response: OptimizeResponseDTO, removals: RemovalSearch): OptimizeResponseDTO {
		if (pool.variables.length === 0) return { ...response, failure: 'nothing_to_place' }

		response.failure = creditFailure(response.credits, constraints)
		if (!response.failure) {
			const { assignments, partial } = rank(pool.variables, constraints, SOLVER_BUDGET_MS)
			response.partial = partial && (assignments.length === 0 || scoreCandidate(assignments[0]!, constraints).total > 0)
			if (assignments.length > 0) {
				response.full_candidates = diversityFilter(assignments, MAX_CANDIDATES).map(assignment => toCandidate(assignment, pool, constraints))
				if (removals === 'always') response.removal_candidates = OptimizerService.findRemovals(pool, constraints)
				return response
			}
			response.failure = pool.blocked.length > 0 ? 'blocked_times' : 'clash'
		}

		if (response.failure === 'clash') response.near_candidates = OptimizerService.findNear(pool, constraints)
		response.removal_candidates = OptimizerService.findRemovals(pool, constraints)
		return response
	}

	private static findNear(pool: Pool, constraints: SolverConstraints): NearCandidateDTO[] {
		const deadline = Date.now() + SOLVER_BUDGET_MS
		const { assignments } = rank(pool.variables, constraints, SOLVER_BUDGET_MS / 2, weeklyClash)
		const datesOf = rememberPairs(datesOfClash)
		const byClashes: { assignment: SolverAssignment; clashes: NearCandidateDTO['date_clashes'] }[] = []
		for (const assignment of assignments) {
			if (Date.now() > deadline) break
			byClashes.push({ assignment, clashes: dateClashes(assignment, pool.courses, datesOf) })
		}
		byClashes.sort((a, b) => a.clashes.length - b.clashes.length)
		const kept = diversityFilter(
			byClashes.map(({ assignment }) => assignment),
			3
		)
		return byClashes
			.filter(({ assignment }) => kept.includes(assignment))
			.map(({ assignment, clashes }) => ({ ...toCandidate(assignment, pool, constraints), date_clashes: clashes }))
	}

	private static findRemovals(pool: Pool, constraints: SolverConstraints): RemovalCandidateDTO[] {
		const deadline = Date.now() + SOLVER_BUDGET_MS
		const placeable = [...new Set(pool.variables.map(variable => variable.courseId))]
		const removals: RemovalCandidateDTO[] = []
		for (const [index, courseId] of placeable.entries()) {
			const course = pool.courses.get(courseId)!
			const variables = pool.variables.filter(variable => variable.courseId !== courseId)
			if (variables.length === 0 || creditFailure(creditsOf({ ...pool, variables }), constraints)) continue
			// Every course gets a fair share of what is left, so the last ones are tried too.
			const budget = (deadline - Date.now()) / (placeable.length - index)
			if (budget <= 0) break
			const [best] = rank(variables, constraints, budget).assignments
			if (best) removals.push({ ...toCandidate(best, pool, constraints), dropped_course: toRef(course) })
		}
		return removals.sort((a, b) => a.score.total - b.score.total).slice(0, MAX_CANDIDATES)
	}

	private static explore(pool: Pool, courses: MCPCourse[], constraints: SolverConstraints, response: OptimizeResponseDTO): OptimizeResponseDTO {
		// A lower credit limit describes the finished timetable, so it says nothing about a basket that is still growing.
		const limits = { ...constraints, credit_min: undefined }
		if (pool.variables.length > 0 && solveWithDeadline(pool.variables, SOLVER_BUDGET_MS).candidates.length === 0) {
			return { ...response, failure: pool.blocked.length > 0 ? 'blocked_times' : 'clash', explore_results: [] }
		}

		const deadline = Date.now() + EXPLORE_BUDGET_MS
		const results: ExploreResultDTO[] = []
		for (const [index, course] of courses.entries()) {
			const added = buildPool([course], constraints)
			if (added.unscheduled.length > 0) {
				response.unscheduled_courses.push(toRef(course))
				continue
			}
			const joined: Pool = {
				courses: new Map([...pool.courses, [course.id, course]]),
				variables: [...pool.variables, ...added.variables],
				unscheduled: [],
				blocked: []
			}
			const budget = Math.max(20, (deadline - Date.now()) / (courses.length - index))
			const best = creditFailure(creditsOf(joined), limits) ? undefined : rank(joined.variables, constraints, budget).assignments[0]
			results.push({ ...toRef(course), ects: course.ects ?? null, best_candidate: best ? toCandidate(best, joined, constraints) : null })
		}

		results.sort((a, b) => (a.best_candidate?.score.total ?? Infinity) - (b.best_candidate?.score.total ?? Infinity) || 0)
		return { ...response, explore_results: results }
	}
}
