import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { describeSemester, requestedSemester } from '@mcp/Answers/Semester'
import { registerPrompt } from '@mcp/tools'

const schema = {
	semester: z
		.enum(['ZS', 'LS'])
		.optional()
		.describe('ZS = winter semester (September to January), LS = summer semester (February to June). Leave out for the one students plan now.'),
	faculty_id: z.string().optional().describe('Faculty of the student, for example FIS or FPH')
}

export default class BuildSchedulePrompt {
	static register(server: McpServer): void {
		registerPrompt(server, {
			name: 'build_schedule',
			title: 'Build a timetable',
			description: 'Help a VŠE student put together a timetable for one semester that they can register.',
			schema,
			handler: ({ semester, faculty_id }) => {
				const period = requestedSemester({ semester })
				return {
					messages: [
						{
							role: 'user',
							content: {
								type: 'text',
								text: `Help me, a VŠE student${faculty_id ? ` of the faculty ${faculty_id}` : ''}, build a timetable for ${describeSemester(period)}.

1. Ask me which courses I want. If I do not know, ask for my program and the semester I started in, find the plan with vse_list_study_plans${faculty_id ? ` (faculty_id "${faculty_id}")` : ''} and read it with vse_get_study_plan.
2. Find each course with vse_search_courses (semester "${period.semester}", academic_year ${period.year}). Do not filter by faculty when you look for a course by name or code: some courses have no faculty in the data.
3. Tell me about the "conditions" of each course: some can be taken only after another one, or not together with it. Ask me whether I meet them.
4. Always call vse_optimize_timetable in mode "build" with all the courses, also when nothing overlaps: it is what chooses one class of every kind. Ask first for days and times I need free (blackout_windows) and for classes I already have (locked_unit_ids).
5. Show the best timetable as a week, with the code, kind, day, time, room and note of every class. Say what "notes" says, mainly which courses are not in it because their times are not published. If nothing fits, tell me the reason and what helps.
6. Finish by saying how old the data is, that you cannot see free seats, and that I should check the classes in InSIS (insis_url) before I register.`
							}
						}
					]
				}
			}
		})
	}
}
