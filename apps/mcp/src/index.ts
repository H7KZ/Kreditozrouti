import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createApp } from '@mcp/app'
import { DatabaseCatalogue } from '@mcp/Catalogue/Catalogue'
import Config from '@mcp/Config/Config'
import { db } from '@mcp/Database/client'
import { listen } from '@mcp/listen'
import { logger } from '@mcp/Logger/logger'
import { createServer } from '@mcp/server'

const isStdio = process.argv.includes('--stdio')

async function main() {
	const catalogue = new DatabaseCatalogue(db)
	// Only a warning, so that a new rule never keeps a server from starting.
	if (Config.jwtSecret.length < 32) logger.warn('mcp.weak_secret: MCP_JWT_SECRET should have at least 32 characters')
	if (isStdio) {
		const server = createServer(catalogue)
		const transport = new StdioServerTransport()
		await server.connect(transport)
		// stdio - keep alive until stdin closes
		await new Promise<void>(resolve => process.stdin.on('close', resolve))
	} else {
		const server = await listen(createApp(catalogue), Config.port)
		logger.info({ port: Config.port }, 'MCP server listening')
		// Docker stops with SIGTERM: stop accepting, close open streams after 10 s, then exit.
		const shutdown = (): void => {
			logger.info('mcp.shutdown')
			setTimeout(() => server.closeAllConnections(), 10_000).unref()
			server.close(() => process.exit(0))
		}
		// Node would end the process, and with it the requests of everybody else.
		process.on('unhandledRejection', error => logger.error({ err: error }, 'mcp.unhandled_rejection'))
		process.on('SIGTERM', shutdown)
		process.on('SIGINT', shutdown)
	}
}

main().catch(err => {
	logger.error(err, 'Fatal error')
	process.exit(1)
})
