import { once } from 'node:events'
import { createServer } from 'node:http'
import type { RequestListener, Server } from 'node:http'

/**
 * Longer than the 90 seconds Traefik keeps an idle connection, so that Traefik is always the one to close it. The other way round,
 * a request can meet a connection that is just being closed and fails.
 */
const KEEP_ALIVE_MS = 95_000

/** Resolves once the server takes requests and rejects when it cannot, for example because the port is taken. */
export async function listen(app: RequestListener, port: number): Promise<Server> {
	const server = createServer(app)
	server.keepAliveTimeout = KEEP_ALIVE_MS
	// Has to be the longer of the two, or it could cut the idle connection first.
	server.headersTimeout = KEEP_ALIVE_MS + 5000
	server.listen(port)
	await once(server, 'listening')
	return server
}
