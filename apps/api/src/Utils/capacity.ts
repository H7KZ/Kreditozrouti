import { Request, Response } from 'express'
import { Errors } from '@api/Errors'
import { visitorKey } from '@api/Utils/visitorAddress'

type Handler = (req: Request, res: Response) => Promise<unknown>

interface CapacityOptions {
	/** Requests one process works on at once. */
	slots: number
	/** Longest a request waits for a slot. */
	maxWaitMs: number
	/** From arrival to an answer, whatever the answer is. */
	answerWithinMs: number
	/** Slots one address may hold while others wait. */
	slotsPerVisitor?: number
}

interface Waiting {
	visitor: string
	start: (isFree: boolean) => void
}

const RETRY_AFTER_SECONDS = 5
const refusal = (message: string) => Errors.unavailable(message, { retryAfterSeconds: RETRY_AFTER_SECONDS })

/**
 * Bounds the requests that need the database, across every handler it wraps. Without a bound, a database at its limit answers
 * everybody after the browser has given up; with it, those who can be answered in time are, and the rest hear so before that.
 *
 * Everybody may wait the full time. Refusing newcomers because the line is long sounds kinder, but turns away many who would have
 * been answered: a peak is short, and refused students ask again at once.
 *
 * Requests wait in order, except that a slot goes past an address that already holds its share while somebody else waits. Students
 * at the university share one, so its share is most of the slots. A slot is free again when the handler is done with it, not when the visitor leaves, because its queries
 * run on. Somebody who left while waiting costs nothing.
 */
export function createCapacity({ slots, maxWaitMs, answerWithinMs, slotsPerVisitor = slots }: CapacityOptions): (handler: Handler) => Handler {
	let running = 0
	const held = new Map<string, number>()
	const waiting: Waiting[] = []

	const hold = (visitor: string, change: 1 | -1) => {
		const count = (held.get(visitor) ?? 0) + change
		if (count > 0) held.set(visitor, count)
		else held.delete(visitor)
	}

	const release = (visitor: string) => {
		hold(visitor, -1)
		const index = waiting.findIndex(({ visitor }) => (held.get(visitor) ?? 0) < slotsPerVisitor)
		const [next] = waiting.splice(Math.max(index, 0), 1)
		if (!next) {
			running--
			return
		}
		hold(next.visitor, 1)
		next.start(true)
	}

	/** Whether the request had to wait, or null when no slot came free in time or the visitor left. */
	function acquire(res: Response, visitor: string): Promise<{ hasWaited: boolean } | null> {
		if (running < slots) {
			running++
			hold(visitor, 1)
			return Promise.resolve({ hasWaited: false })
		}

		return new Promise(resolve => {
			const leave = () => {
				waiting.splice(waiting.indexOf(entry), 1)
				settle(false)
			}
			const settle = (isFree: boolean) => {
				clearTimeout(timer)
				res.off('close', leave)
				resolve(isFree ? { hasWaited: true } : null)
			}
			const entry: Waiting = { visitor, start: settle }
			const timer = setTimeout(leave, maxWaitMs)
			res.once('close', leave)
			waiting.push(entry)
		})
	}

	return handler => async (req, res) => {
		const arrived = Date.now()
		const visitor = visitorKey(req.ip)
		const slot = await acquire(res, visitor)
		if (!slot) {
			if (res.closed) return
			throw refusal('Too many students are searching right now. Please try again in a moment.')
		}

		const answer = async () => {
			// Many ask the same when registration opens, and somebody ahead in the line may have been answered meanwhile.
			const lookAgain = res.locals.lookAgain as (() => Promise<boolean>) | undefined
			if (slot.hasWaited && (await lookAgain?.())) return
			await handler(req, res)
			// The visitor has the answer already; the next in the line may ask the same and has to find it.
			await res.locals.stored
		}
		const work = answer().finally(() => release(visitor))
		let timer: NodeJS.Timeout | undefined
		const late = new Promise<'late'>(resolve => {
			timer = setTimeout(() => resolve('late'), answerWithinMs - (Date.now() - arrived))
		})
		const outcome = await Promise.race([work, late]).finally(() => clearTimeout(timer))
		if (outcome !== 'late' || res.headersSent) return

		// The handler finishes for nobody and then finds the answer sent.
		work.catch(() => undefined)
		throw refusal('The answer took too long. Please try again in a moment.')
	}
}

/**
 * For everything a visitor's search needs from MySQL. The browser gives up after 10 seconds (`apps/web/src/api.ts`), so an answer
 * at 9.5 still arrives, and work that starts at 8.5 has a second left. A few searches at once keep all connections of the pool
 * busy; more would only take turns.
 */
export const withinCapacity = createCapacity({ slots: 4, slotsPerVisitor: 3, maxWaitMs: 8500, answerWithinMs: 9500 })
