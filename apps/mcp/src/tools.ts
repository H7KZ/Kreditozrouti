import type { Catalogue } from '@mcp/Catalogue/Catalogue'
import type { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult, GetPromptResult, ReadResourceResult } from '@modelcontextprotocol/sdk/types.js'
import type { ZodRawShape } from 'zod'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { SolverBusy, SolverQueue } from '@mcp/Limits/SolverQueue'
import { logger } from '@mcp/Logger/logger'

/** A mistake in the question. The message reaches the assistant, so it says what to do instead. */
export class ToolError extends Error {}

const UNAVAILABLE = 'Course data is not available right now. Try again in a few minutes. This is a fault of the server, not of the question.'

/** Text for the client. Anything but a ToolError can hold addresses or queries, so it goes to the log only. */
function publicMessage(error: unknown, source: string): string {
	if (error instanceof ToolError || error instanceof SolverBusy) return error.message
	logger.error({ err: error, source }, 'mcp.request_failed')
	return UNAVAILABLE
}

/**
 * Serializes a payload for an MCP response. MCP output can reach AI models outside our control, so
 * lecturer names (personal data) are dropped here; the shared services still return them to the web app.
 */
export function toMcpJson(value: unknown): string {
	return JSON.stringify(value, (key, v: unknown) => (key === 'lecturer' ? undefined : v))
}

/** Schema that refuses unknown parameters by name. Dropping them would make an answer look filtered when it is not. */
export function strict<S extends ZodRawShape>(shape: S) {
	return z.strictObject(shape, {
		error: issue =>
			issue.code === 'unrecognized_keys'
				? `Unknown parameter: ${issue.keys?.join(', ')}. The call was not carried out. Valid parameters: ${Object.keys(shape).join(', ')}.`
				: undefined
	})
}

const solverTools = new Set<string>()
const solverQueue = new SolverQueue()

/** Whether a call of this tool blocks the server while it searches for a timetable, so the strict limit counts it. */
export const runsSolver = (name: string | undefined): boolean => name !== undefined && solverTools.has(name)

export function defineTool<S extends ZodRawShape>(def: {
	name: string
	title: string
	description: string
	schema: S
	/** Required, so a new tool cannot miss the strict limit: true when the handler solves or compares timetables. */
	runsSolver: boolean
	handler: (args: z.infer<z.ZodObject<S>>, catalogue: Catalogue) => Promise<object>
}) {
	if (def.runsSolver) solverTools.add(def.name)
	return def
}

export function registerTool<S extends ZodRawShape>(server: McpServer, catalogue: Catalogue, def: ReturnType<typeof defineTool<S>>): void {
	server.registerTool(
		def.name,
		{
			title: def.title,
			description: def.description,
			inputSchema: strict(def.schema as ZodRawShape),
			annotations: { readOnlyHint: true, openWorldHint: false }
		},
		async (args, { authInfo }): Promise<CallToolResult> => {
			// Without a sign-in the client runs this process on its own computer.
			const address = (authInfo?.extra?.address as string | undefined) ?? 'local'
			const answer = () => def.handler(args as z.infer<z.ZodObject<S>>, catalogue)
			try {
				const result = def.runsSolver ? await solverQueue.run(address, answer) : await answer()
				return { content: [{ type: 'text', text: toMcpJson(result) }] }
			} catch (error) {
				return { content: [{ type: 'text', text: publicMessage(error, def.name) }], isError: true }
			}
		}
	)
}

async function readJson(uri: URL, read: () => Promise<object>): Promise<ReadResourceResult> {
	try {
		return { contents: [{ uri: uri.toString(), mimeType: 'application/json', text: toMcpJson(await read()) }] }
	} catch (error) {
		throw new McpError(error instanceof ToolError ? ErrorCode.InvalidParams : ErrorCode.InternalError, publicMessage(error, uri.toString()))
	}
}

export function registerResource(server: McpServer, def: { name: string; uri: string; description: string; read: () => Promise<object> }): void {
	server.registerResource(def.name, def.uri, { description: def.description, mimeType: 'application/json' }, uri => readJson(uri, def.read))
}

/** The parts of a resource address as a person means them: `%C3%A1` is `á`. */
function decodeVariables(variables: Record<string, string>): Record<string, string> {
	return Object.fromEntries(
		Object.entries(variables).map(([name, value]) => {
			try {
				return [name, decodeURIComponent(value)]
			} catch {
				throw new ToolError(`"${value}" in the address cannot be read: "%" has to be followed by the code of a character.`)
			}
		})
	)
}

/** `read` gets the variables of the address decoded. */
export function registerResourceTemplate(
	server: McpServer,
	def: { name: string; template: ResourceTemplate; description: string; read: (variables: Record<string, string>) => Promise<object> }
): void {
	server.registerResource(def.name, def.template, { description: def.description, mimeType: 'application/json' }, (uri, variables) =>
		readJson(uri, async () => def.read(decodeVariables(variables as Record<string, string>)))
	)
}

export function definePrompt<S extends ZodRawShape>(def: {
	name: string
	title: string
	description: string
	schema: S
	handler: (args: z.infer<z.ZodObject<S>>) => GetPromptResult
}) {
	return def
}

export function registerPrompt<S extends ZodRawShape>(server: McpServer, def: ReturnType<typeof definePrompt<S>>): void {
	const argsSchema = def.schema as ZodRawShape
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	server.registerPrompt(def.name, { title: def.title, description: def.description, argsSchema }, (args, _extra) =>
		def.handler(args as z.infer<z.ZodObject<S>>)
	)
}
