import type { Catalogue } from '@mcp/Catalogue/Catalogue'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { parseFaculty } from '@mcp/Courses/CourseSearch'
import { registerResource, registerResourceTemplate } from '@mcp/tools'
import { describePlan } from '@mcp/Tools/StudyPlanTools'

export default class StudyPlanResources {
	static register(server: McpServer, catalogue: Catalogue): void {
		registerResource(server, {
			name: 'VŠE Study Plans',
			uri: 'vse://study-plans',
			description: 'All VŠE study plans with their ids. Long: vse_list_study_plans finds a single plan faster.',
			read: async () => (await catalogue.studyPlans()).map(describePlan)
		})
		registerResourceTemplate(server, {
			name: 'VŠE Study Plans by Faculty',
			template: new ResourceTemplate('vse://study-plans/{faculty_id}', { list: undefined }),
			description: 'Study plans of one faculty, for example vse://study-plans/FIS.',
			read: async ({ faculty_id = '' }) => {
				const faculty = await parseFaculty(catalogue, faculty_id)
				return (await catalogue.studyPlans()).filter(plan => plan.faculty_id === faculty).map(describePlan)
			}
		})
	}
}
