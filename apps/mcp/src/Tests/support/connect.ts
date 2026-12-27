import type { Catalogue } from '@mcp/Catalogue/Catalogue'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer } from '@mcp/server'

export function textOf(result: unknown): string {
	const [content] = (result as CallToolResult).content
	return content?.type === 'text' ? content.text : ''
}

/** A real MCP client talking to the server in memory, as an assistant does. */
export async function connect(catalogue: Catalogue) {
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
	const client = new Client({ name: 'test', version: '1' })
	await Promise.all([createServer(catalogue).connect(serverSide), client.connect(clientSide)])
	return {
		client,
		/** Parsed answer of a tool; throws when the tool reports an error. */
		ask: async (name: string, args: Record<string, unknown>) => {
			const result = await client.callTool({ name, arguments: args })
			if (result.isError) throw new Error(textOf(result))
			return JSON.parse(textOf(result))
		},
		/** Text of the error a tool reports. */
		refusal: async (name: string, args: Record<string, unknown>): Promise<string> => {
			const result = await client.callTool({ name, arguments: args })
			if (!result.isError) throw new Error(`Expected an error, got ${textOf(result)}`)
			return textOf(result)
		}
	}
}
