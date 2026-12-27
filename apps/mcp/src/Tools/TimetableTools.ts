import type { Catalogue } from '@mcp/Catalogue/Catalogue'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { MAX_POOL_SIZE } from '@kreditozrouti/core/domain'
import { describeBrokenConditions, withConditions } from '@mcp/Answers/Conditions'
import { dataFromAll } from '@mcp/Answers/CourseAnswer'
import { describeSemester, semesterParams } from '@mcp/Answers/Semester'
import { canCombine, comparePairs, describeMissingTimes, kindsWithoutTimes } from '@mcp/Courses/Combining'
import { courseRef, findCourses } from '@mcp/Courses/CourseRefs'
import { defineTool, registerTool, ToolError } from '@mcp/tools'

function answer(all: boolean | null, impossible: readonly string[], hasOverlaps: boolean, hasUnclear: boolean): string {
	if (impossible.length > 0) return `No. These cannot be taken together: ${impossible.join('; ')}.`
	if (all === null) return 'Not clear: there are too many combinations to try all of them. Ask vse_optimize_timetable.'
	if (!all && hasUnclear) return 'No. Not all of these courses can be taken at once. vse_optimize_timetable says which one to leave out.'
	if (!all) return 'No. Every two of these courses can be combined, but not all of them at once. vse_optimize_timetable says which one to leave out.'
	if (hasOverlaps) return 'Yes, when the right classes are chosen. vse_optimize_timetable chooses them.'
	return 'Yes. No classes of these courses overlap.'
}

export default class TimetableTools {
	private static readonly checkConflictsTool = defineTool({
		name: 'vse_check_timetable_conflicts',
		title: 'Check conflicts',
		description:
			'Say whether courses can be taken together in one semester. Overlaps between single classes are normal, because a course usually offers several: two courses conflict only when can_be_combined is false. Read "answer" and "notes" first; notes name the courses that could not be checked and conditions of InSIS that forbid the combination.',
		runsSolver: true,
		schema: {
			course_ids: z.array(courseRef).min(1).max(MAX_POOL_SIZE).describe('Course codes such as "4EK201", or ids from an earlier answer'),
			...semesterParams
		},
		handler: async (input, catalogue) => {
			const { courses, period, notFound, notes } = await findCourses(catalogue, input.course_ids, input)
			if (courses.length === 0) throw new ToolError(notes.join(' '))

			const checked = courses.filter(course => kindsWithoutTimes(course) !== 'all')
			const broken = describeBrokenConditions(courses)
			const pairs = comparePairs(checked)
			const impossible = pairs.overlapping.filter(pair => pair.can_be_combined === false).map(pair => pair.courses.join(' + '))
			const all = impossible.length > 0 ? false : canCombine(checked)
			const isCompared = checked.length > 1
			return {
				answer: withConditions(
					broken,
					isCompared
						? answer(
								all,
								impossible,
								pairs.overlapping.length > 0,
								pairs.overlapping.some(pair => pair.can_be_combined === null)
							) + (checked.length < courses.length || notFound.length > 0 ? ' This covers only the checked courses.' : '')
						: 'Nothing was compared: fewer than two of these courses have times in our data.'
				),
				notes: [...notes, ...describeMissingTimes(courses)],
				semester: describeSemester(period),
				data: dataFromAll(courses),
				checked: checked.map(course => course.ident),
				not_found: notFound,
				without_timetable: courses.filter(course => !checked.includes(course)).map(course => course.ident),
				all_can_be_combined: isCompared ? all : null,
				pairs_with_overlaps: pairs.overlapping,
				pairs_without_overlaps: pairs.free
			}
		}
	})

	static register(server: McpServer, catalogue: Catalogue): void {
		registerTool(server, catalogue, TimetableTools.checkConflictsTool)
	}
}
