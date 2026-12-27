import type { Catalogue } from '@mcp/Catalogue/Catalogue'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerResource } from '@mcp/tools'

export default class FacultyResources {
	static register(server: McpServer, catalogue: Catalogue): void {
		registerResource(server, {
			name: 'VŠE Faculties',
			uri: 'vse://faculties',
			description: 'All VŠE faculties with the codes the tools take as faculty_id, for example FIS.',
			read: () => catalogue.faculties()
		})
	}
}
