import type { Catalogue } from '@mcp/Catalogue/Catalogue'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerResourceTemplate } from '@mcp/tools'
import CourseTools from '@mcp/Tools/CourseTools'

export default class CourseResources {
	static register(server: McpServer, catalogue: Catalogue): void {
		registerResourceTemplate(server, {
			name: 'VŠE Course',
			template: new ResourceTemplate('vse://course/{id}', { list: undefined }),
			description: 'One VŠE course by its code (in the semester students plan now) or by its id: the same answer as vse_get_course.',
			read: ({ id = '' }) => CourseTools.describe(catalogue, id)
		})
	}
}
