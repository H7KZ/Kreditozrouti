import { setTimeout as sleep } from 'node:timers/promises'
import type { Server } from 'node:http'

interface ShutdownOptions {
	/** Tells the router to stop sending requests. */
	announce: () => void
	/** How long requests are still taken after that. Longer than the router needs to notice. */
	drainMs: number
	/** How long running requests may take after that; open streams are cut then. */
	closeMs: number
}

/** Stops a server without losing a request: say so first, keep serving until nobody asks any more, then close. */
export async function drainAndClose(server: Server, { announce, drainMs, closeMs }: ShutdownOptions): Promise<void> {
	announce()
	await sleep(drainMs)

	const cut = setTimeout(() => server.closeAllConnections(), closeMs)
	await new Promise<void>(resolve => server.close(() => resolve()))
	clearTimeout(cut)
}
