import type { Database, MCPFaculty } from '@kreditozrouti/types'
import type { Kysely } from 'kysely'

/** Reads the faculty list from insis_faculties for the MCP server (apps/mcp FacultyResources). */
export default class FacultyService {
	static async list(db: Kysely<Database>): Promise<MCPFaculty[]> {
		const rows = await db.selectFrom('insis_faculties').select(['id', 'title']).orderBy('id', 'asc').execute()
		return rows.map(row => ({ id: row.id, title: row.title ?? null }))
	}
}
