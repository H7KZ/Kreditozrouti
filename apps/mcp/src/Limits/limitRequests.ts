import type { NextFunction, Request, Response } from 'express'
import { ipKeyGenerator } from 'express-rate-limit'
import { RateLimit } from '@mcp/Limits/RateLimit'
import { runsSolver } from '@mcp/tools'

/** JSON-RPC code of the range left to servers, for requests that are not tool calls. */
const RATE_LIMITED = -32_000

/** Assistants send one message at a time. Longer batches would get an answer much larger than the question. */
const MAX_BATCH = 20

interface Message {
	id?: string | number
	method?: string
	params?: { name?: string }
}

/** Requests a minute of one kind: for one sign-in, and for one address together. */
interface Limit {
	what: string
	perSignIn: RateLimit
	perAddress: RateLimit
	cost: (messages: readonly Message[]) => number
}

/**
 * Web assistants call from the servers of their provider, so students share an address: the limit that is reached first
 * counts one sign-in. A sign-in is free to make, so the address has its own, higher limit.
 */
function limits(): { solver: Limit; all: Limit } {
	return {
		solver: {
			what: 'Conflict checks and timetables are limited to 20 a minute together.',
			perSignIn: new RateLimit(20),
			perAddress: new RateLimit(30),
			cost: messages => messages.filter(message => message.method === 'tools/call' && runsSolver(message.params?.name)).length
		},
		all: {
			what: 'This server is limited to 100 requests a minute.',
			perSignIn: new RateLimit(100),
			perAddress: new RateLimit(300),
			cost: messages => messages.length
		}
	}
}

/** Refuses in the words of the protocol: an assistant reads a tool result, but sees a plain 429 as a broken server. */
function refuse(res: Response, body: unknown, messages: readonly Message[], what: string, seconds: number): void {
	const text = `${what} Wait ${seconds} seconds and try again.`
	const answers = messages
		.filter(message => message.id !== undefined)
		.map(({ id, method }) =>
			method === 'tools/call'
				? { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError: true } }
				: { jsonrpc: '2.0', id, error: { code: RATE_LIMITED, message: text } }
		)
	const isToolCall = messages.some(message => message.method === 'tools/call')
	res.status(isToolCall ? 200 : 429)
		.set('Retry-After', String(seconds))
		.json(Array.isArray(body) ? answers : (answers[0] ?? { jsonrpc: '2.0', id: null, error: { code: RATE_LIMITED, message: text } }))
}

/** Limits the requests of one sign-in, which `requireBearer` left in `res.locals`. Every message of a batch counts. */
export function limitRequests() {
	const { solver, all } = limits()
	return (req: Request, res: Response, next: NextFunction): void => {
		const body: unknown = req.body
		const messages = (Array.isArray(body) ? body : [body]).filter((message): message is Message => typeof message === 'object' && message !== null)
		const signIn = String(res.locals.signInId)
		// One IPv6 user has a whole network of addresses, so the network counts as one address. A /56, wider than in the api:
		// a home often gets that many, and a timetable search costs more than any request there.
		const address = req.ip ? ipKeyGenerator(req.ip) : 'unknown'
		res.locals.address = address

		if (messages.length > MAX_BATCH && all.perAddress.wait(address, 1) === 0) {
			all.perAddress.count(address, 1)
			res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: RATE_LIMITED, message: `Send at most ${MAX_BATCH} messages in one request.` } })
			return
		}

		for (const { what, perSignIn, perAddress, cost } of [solver, all]) {
			const seconds = Math.max(perSignIn.wait(signIn, cost(messages)), perAddress.wait(address, cost(messages)))
			if (seconds > 0) {
				// A refusal is work as well, so asking without end uses up the limit of the address.
				all.perAddress.count(address, 1)
				refuse(res, body, messages.slice(0, MAX_BATCH), what, seconds)
				return
			}
		}
		for (const { perSignIn, perAddress, cost } of [solver, all]) {
			const requests = cost(messages)
			if (requests === 0) continue
			perSignIn.count(signIn, requests)
			perAddress.count(address, requests)
		}
		next()
	}
}
