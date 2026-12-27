import { Request, Response } from 'express'
import { Errors } from '@api/Errors'

type Handler = (req: Request, res: Response) => Promise<unknown>

interface CapacityOptions {
	/** Requests one process works on at once. */
	slots: number
	/** Longest a request waits for a slot. */
	maxWaitMs: number
	/** From arrival to an answer, whatever the answer is. */
	answerWithinMs: number
}

interface Waiting {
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
 * Requests wait in order. A slot is free again when the handler is done with it, not when the visitor leaves, because its queries
 * run on. Somebody who left while waiting costs nothing.
 */
export function createCapacity({ slots, maxWaitMs, answerWithinMs }: CapacityOptions): (handler: Handler) => Handler {
	let running = 0
	const waiting: Waiting[] = []

	const release = () => {
		const next = waiting.shift()
		if (next) next.start(true)
		else running--
	}

	/** Whether the request had to wait, or null when no slot came free in time or the visitor left. */
	function acquire(res: Response): Promise<{ hasWaited: boolean } | null> {
		if (running < slots) {
			running++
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
			const entry: Waiting = { start: settle }
			const timer = setTimeout(leave, maxWaitMs)
			res.once('close', leave)
			waiting.push(entry)
		})
	}

	return handler => async (req, res) => {
		const arrived = Date.now()
		const slot = await acquire(res)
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
		const work = answer().finally(release)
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
export const withinCapacity = createCapacity({ slots: 4, maxWaitMs: 8500, answerWithinMs: 9500 })
