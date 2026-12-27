import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { registerPrompt } from '@mcp/tools'

const schema = {
	faculty_id: z.string().describe('Faculty of the student, for example FIS or FPH')
}

export default class ExplorePlanPrompt {
	static register(server: McpServer): void {
		registerPrompt(server, {
			name: 'explore_plan',
			title: 'Explore a study plan',
			description: 'Go through the courses of a VŠE study plan.',
			schema,
			handler: ({ faculty_id }) => ({
				messages: [
					{
						role: 'user',
						content: {
							type: 'text',
							text: `Help me, a VŠE student of the faculty ${faculty_id}, understand my study plan.

1. Ask me for my program and the semester I started in. Find the plan with vse_list_study_plans (faculty_id "${faculty_id}") and show me the matching ones when there are more.
2. Read the one I choose with vse_get_study_plan.
3. Summarize its sections: the compulsory courses by name with credits, the electives by what they are about, and what is only counted.
4. Ask me what I have completed and what interests me, and find courses for me with vse_search_courses, study_plan_id and category.
5. Offer to build a timetable from the courses I choose with vse_optimize_timetable.`
						}
					}
				]
			})
		})
	}
}
