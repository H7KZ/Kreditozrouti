import type { ClassOption } from '@kreditozrouti/core/domain'
import type { MCPCourse, OptimizerCandidateDTO, OptimizeRequest, OptimizeResponseDTO, SolverConstraints, TimeSelection } from '@kreditozrouti/types'
import type { Catalogue } from '@mcp/Catalogue/Catalogue'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { CAMPUS_TRAVEL_MINUTES, classOptions, MAX_EXPLORE_POOL_SIZE, MAX_POOL_SIZE } from '@kreditozrouti/core/domain'
import OptimizerService from '@kreditozrouti/core/services/OptimizerService'
import { DayValues } from '@kreditozrouti/types'
import { describeBrokenConditions, describeConditions, withConditions } from '@mcp/Answers/Conditions'
import { CAPACITY_NOTE, dataFrom, EXCEPTIONS_NOTE, insisUrl } from '@mcp/Answers/CourseAnswer'
import { describeMeetings, isoDate, meetsWithin } from '@mcp/Answers/Meetings'
import { describeSemester, semesterParams } from '@mcp/Answers/Semester'
import { comparePairs, kindsWithoutTimes } from '@mcp/Courses/Combining'
import { courseRef, findCourses } from '@mcp/Courses/CourseRefs'
import { defineTool, registerTool, strict, ToolError } from '@mcp/tools'
import { clock, clockEnd } from '@mcp/Tools/params'

/** Timetables in one answer. More of them differ in a class or two and are not compared by anybody. */
const SHOWN = 3
const SHOWN_NEAR = 2

const BlockedWindow = strict({
	day: z.enum(DayValues).describe('Weekday to keep free'),
	time_from: clock.optional().describe('Start of the blocked time, HH:MM; leave out to block from the morning'),
	time_to: clockEnd.optional().describe('End of the blocked time, HH:MM; leave out to block until the evening')
})
	.transform(({ day, time_from = 0, time_to = 24 * 60 }): TimeSelection => ({ day, time_from, time_to }))
	.refine(window => window.time_from < window.time_to, 'A blocked window needs time_from before time_to.')

const Constraints = strict({
	blackout_windows: z
		.array(BlockedWindow)
		.max(50)
		.optional()
		.describe('Times that must stay free of classes, single dates included. {"day":"wednesday"} alone keeps the whole day free.'),
	preferred_days: z.array(z.enum(DayValues)).optional().describe('Only a preference: classes on other days make the score worse but are possible'),
	max_consecutive_minutes: z.number().int().min(1).optional().describe('Longest time without a break the student wants. Also only a preference.'),
	credit_min: z.number().min(0).optional().describe('Lowest sum of ECTS credits of the timetable'),
	credit_max: z.number().min(0).optional().describe('Highest sum of ECTS credits of the timetable')
})

function plural(count: number, one: string, many: string): string {
	return `${count} ${count === 1 ? one : many}`
}

/** Units of the wanted timetable as one row per class. `units` repeats a class for each of its meetings. */
function describeClasses(candidate: OptimizerCandidateDTO, courses: readonly MCPCourse[], only?: number) {
	const chosen = new Map(candidate.units.map(({ courseId, unitId, unitType }) => [`${courseId}:${unitId}:${unitType}`, { courseId, unitId, unitType }]))
	return [...chosen.values()]
		.filter(({ courseId }) => only === undefined || courseId === only)
		.map(({ courseId, unitId, unitType }) => {
			const course = courses.find(({ id }) => id === courseId)!
			const unit = course.units.find(({ id }) => id === unitId)
			const meetings =
				classOptions(course)
					.get(unitType)
					?.find(option => option.unitId === unitId)?.meetings ?? []
			return {
				course: course.ident,
				kind: unitType,
				unit_id: unitId,
				when: describeMeetings(meetings),
				rooms: [...new Set(meetings.flatMap(meeting => meeting.location ?? []))],
				capacity_total: unit?.capacity ?? null,
				...(unit?.note && { note: unit.note }),
				...(unit?.has_exceptions && { exceptions: EXCEPTIONS_NOTE })
			}
		})
}

function describeScore({ score }: OptimizerCandidateDTO) {
	const reasons: string[] = []
	if (score.campus_conflicts > 0)
		reasons.push(`${plural(score.campus_conflicts, 'move', 'moves')} between campuses with less than ${CAMPUS_TRAVEL_MINUTES} minutes for it`)
	if (score.gap_minutes > 0) reasons.push(`${score.gap_minutes} minutes of gaps between classes a week`)
	if (score.off_preferred_days > 0) reasons.push(`${plural(score.off_preferred_days, 'class', 'classes')} outside the preferred days`)
	if (score.long_study_blocks > 0) reasons.push(`${plural(score.long_study_blocks, 'time', 'times')} longer without a break than wanted`)
	return { score: score.total, score_reasons: reasons.length > 0 ? reasons : ['no gaps and no hurried move between campuses'] }
}

function describeTimetable(candidate: OptimizerCandidateDTO, courses: readonly MCPCourse[]) {
	return { ...describeScore(candidate), classes: describeClasses(candidate, courses) }
}

/** The kind of teaching of which the blocked times leave no class. */
function blockedKinds(course: MCPCourse, windows: readonly TimeSelection[], locked: readonly number[]): string[] {
	const isHit = (option: ClassOption) => meetsWithin(option, windows)
	return [...classOptions(course)].flatMap(([kind, options]) => {
		const timed = options.filter(option => option.meetings.length > 0)
		const kept = timed.filter(option => locked.includes(option.unitId))
		return (kept.length > 0 ? kept : timed).every(isHit) ? kind : []
	})
}

function explainFailure(result: OptimizeResponseDTO, basket: readonly MCPCourse[], constraints: SolverConstraints, locked: readonly number[]): string {
	switch (result.failure) {
		case 'nothing_to_place':
			return 'No timetable: none of these courses has times in our data. This does not mean they have no classes; look at them in InSIS.'
		case 'credits_too_low':
			return `No timetable: the courses that can be placed have ${result.credits} ECTS together, less than credit_min ${constraints.credit_min}. Add courses or lower credit_min.`
		case 'credits_too_high':
			return `No timetable: the courses have ${result.credits} ECTS together, more than credit_max ${constraints.credit_max}. Leave a course out or raise credit_max.`
		case 'blocked_times': {
			const blocked = basket
				.filter(course => result.blocked_courses.some(ref => ref.course_id === course.id))
				.map(course => `every ${blockedKinds(course, constraints.blackout_windows ?? [], locked).join(' and every ') || 'class'} of ${course.ident}`)
			return `No timetable: the blocked times hit ${blocked.join(', ')}. Free some of that time or leave the course out.`
		}
		default: {
			const impossible = comparePairs(basket)
				.overlapping.filter(pair => pair.can_be_combined === false)
				.map(pair => pair.courses.join(' + '))
			if (impossible.length > 0) return `No timetable: these courses overlap whatever classes are chosen: ${impossible.join('; ')}.`
			const cause = locked.length > 0 || constraints.blackout_windows?.length ? ' with the locked classes and the blocked times' : ''
			return `No timetable was found: every two of these courses can be combined, but not all of them at once${cause}.`
		}
	}
}

/** Refuses a lock that could not be kept, because an answer without the class would look as if it were in it. */
function checkLocks(locked: readonly number[], basket: readonly MCPCourse[]): void {
	const lockedKinds = new Map<string, number>()
	for (const id of locked) {
		const course = basket.find(({ units }) => units.some(unit => unit.id === id))
		if (!course) {
			throw new ToolError(
				`Class ${id} in locked_unit_ids does not belong to any course in course_ids. Use a unit_id from vse_get_course for one of these courses and this semester.`
			)
		}
		const options = [...classOptions(course).values()].flat().filter(option => option.unitId === id && option.meetings.length > 0)
		if (options.length === 0)
			throw new ToolError(`Class ${id} of ${course.ident} has no published time, so it cannot be kept in a timetable. Leave it out of locked_unit_ids.`)
		for (const { unitType } of options) {
			const other = lockedKinds.get(`${course.id}:${unitType}`)
			if (other !== undefined)
				throw new ToolError(`Classes ${other} and ${id} are both a ${unitType} of ${course.ident}. A student takes one of them: lock only one.`)
			lockedKinds.set(`${course.id}:${unitType}`, id)
		}
	}
}

function describeUnplaced(courses: readonly MCPCourse[], unscheduled: OptimizeResponseDTO['unscheduled_courses']): string[] {
	return courses
		.filter(course => unscheduled.some(ref => ref.course_id === course.id))
		.map(course => {
			const missing = kindsWithoutTimes(course)
			const what = missing === 'all' ? 'has no timetable in our data' : `has no published time for its ${missing.join(' and ')}`
			return `${course.ident} ${what}, so it is in NO timetable below and its credits are not counted. This does not mean it has no classes.`
		})
}

export default class OptimizerTools {
	private static readonly optimizeTool = defineTool({
		name: 'vse_optimize_timetable',
		title: 'Build timetable',
		description:
			'Choose one class of every kind for each course so that nothing overlaps, and rank the timetables. mode "build": the student has decided on the courses. mode "explore": keep course_ids and try each of explore_course_ids next to them. Lower score is better, 0 means no gaps and no hurried move between campuses. When nothing fits, "answer" says why and "if_one_is_left_out" says what helps. Read "notes" first. Limited to a few runs a minute: do not call it in a loop.',
		runsSolver: true,
		schema: {
			course_ids: z.array(courseRef).min(1).max(MAX_POOL_SIZE).describe('Course codes such as "4EK201", or ids from an earlier answer'),
			...semesterParams,
			mode: z
				.enum(['build', 'explore'])
				.default('build')
				.describe('build: timetable of course_ids; explore: which of explore_course_ids fit next to them'),
			explore_course_ids: z.array(courseRef).max(MAX_EXPLORE_POOL_SIZE).optional().describe('Codes or ids of the courses to try, only in mode "explore"'),
			locked_unit_ids: z
				.array(z.number().int())
				.max(100)
				.optional()
				.describe('unit_id of classes the student already has and wants to keep; each must belong to one of course_ids'),
			constraints: Constraints.optional().describe('Wishes for the timetable')
		},
		handler: async (input, catalogue) => {
			const { mode, constraints = {}, locked_unit_ids: locked = [], explore_course_ids: exploreRefs = [] } = input
			if (mode === 'explore' && exploreRefs.length === 0)
				throw new ToolError('Mode "explore" needs explore_course_ids: the courses to try next to course_ids.')
			if (mode === 'build' && exploreRefs.length > 0)
				throw new ToolError('explore_course_ids is only used in mode "explore". Set mode to "explore" or leave it out.')

			const found = await findCourses(catalogue, input.course_ids, input)
			const basket = found.courses
			if (basket.length === 0) throw new ToolError(found.notes.join(' '))
			checkLocks(locked, basket)

			const tried = exploreRefs.length > 0 ? await findCourses(catalogue, exploreRefs, found.period) : null
			const all = [...basket, ...(tried?.courses ?? []).filter(course => !basket.some(({ id }) => id === course.id))]
			if (tried && all.some(course => course.semester !== found.period.semester || course.year !== found.period.year)) {
				throw new ToolError('course_ids and explore_course_ids are from different semesters. Use courses of one semester.')
			}

			const request: OptimizeRequest = {
				course_ids: basket.map(course => course.id),
				explore_course_ids: tried?.courses.map(course => course.id),
				constraints,
				mode,
				locked_unit_ids: locked
			}
			const result = OptimizerService.run(all, request)
			const notes = [...found.notes, ...(tried?.notes ?? []), ...describeUnplaced(all, result.unscheduled_courses)]
			if (result.partial) notes.push('Not every combination was tried, so a better timetable may exist.')
			const common = {
				notes,
				semester: describeSemester(found.period),
				capacity_note: CAPACITY_NOTE,
				courses: all.map(course => {
					const conditions = describeConditions(course)
					return {
						ident: course.ident,
						id: course.id,
						title_cs: course.title_cs ?? course.title,
						title_en: course.title_en,
						ects: course.ects,
						data_from: dataFrom(course),
						insis_url: insisUrl(course.url),
						...(conditions.length > 0 && { conditions })
					}
				})
			}
			const { answer, ...rest } =
				mode === 'explore'
					? OptimizerTools.exploreAnswer(result, all, basket, constraints, locked)
					: OptimizerTools.buildAnswer(result, basket, constraints, locked)
			return { answer: withConditions(describeBrokenConditions(basket), answer), ...common, ...rest }
		}
	})

	private static buildAnswer(result: OptimizeResponseDTO, basket: readonly MCPCourse[], constraints: SolverConstraints, locked: readonly number[]) {
		if (!result.failure) {
			const timetables = result.full_candidates.slice(0, SHOWN)
			return {
				answer: `${plural(timetables.length, 'timetable', 'timetables')} without overlaps, ${result.credits} ECTS, best first.`,
				credits: result.credits,
				timetables: timetables.map(candidate => describeTimetable(candidate, basket))
			}
		}
		return {
			answer: explainFailure(result, basket, constraints, locked),
			credits: result.credits,
			timetables: [],
			...(result.near_candidates.length > 0 && {
				overlaps_only_on_single_dates: result.near_candidates.slice(0, SHOWN_NEAR).map(candidate => ({
					overlaps: candidate.date_clashes.map(({ date, course_idents }) => `${isoDate(date)}: ${course_idents.join(' + ')}`),
					...describeTimetable(candidate, basket)
				}))
			}),
			if_one_is_left_out: result.removal_candidates.slice(0, SHOWN).map(candidate => ({
				left_out: candidate.dropped_course.course_ident,
				...describeTimetable(candidate, basket)
			}))
		}
	}

	private static exploreAnswer(
		result: OptimizeResponseDTO,
		all: readonly MCPCourse[],
		basket: readonly MCPCourse[],
		constraints: SolverConstraints,
		locked: readonly number[]
	) {
		if (result.failure)
			return {
				answer: `Nothing was tried, because course_ids alone do not work. ${explainFailure(result, basket, constraints, locked)}`,
				fits: [],
				does_not_fit: []
			}
		const results = result.explore_results ?? []
		const fits = results.filter(entry => entry.best_candidate !== null)
		const isOverLimit = (ects: number | null) => constraints.credit_max !== undefined && result.credits + (ects ?? 0) > constraints.credit_max
		return {
			answer: `${fits.length} of ${plural(results.length, 'tried course fits', 'tried courses fit')}, best first. Each was tried alone: two of them may not fit together.`,
			credits_before: result.credits,
			fits: fits.map((entry, index) => ({
				course: entry.course_ident,
				ects: entry.ects,
				...(index < SHOWN
					? describeTimetable(entry.best_candidate!, all)
					: { ...describeScore(entry.best_candidate!), classes_of_this_course: describeClasses(entry.best_candidate!, all, entry.course_id) })
			})),
			does_not_fit: results
				.filter(entry => entry.best_candidate === null)
				.map(entry => ({
					course: entry.course_ident,
					reason: isOverLimit(entry.ects) ? 'more credits than credit_max' : 'overlaps with the courses in course_ids or with the blocked times'
				}))
		}
	}

	static register(server: McpServer, catalogue: Catalogue): void {
		registerTool(server, catalogue, OptimizerTools.optimizeTool)
	}
}
