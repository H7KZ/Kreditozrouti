import { setImmediate, setTimeout as sleep } from 'node:timers/promises'
import { RateLimit } from '@mcp/Limits/RateLimit'

/** Computing time one address can use in a minute. A usual question takes well under a second. */
const ADDRESS_BUDGET_MS = 20_000

/** Questions that wait at the same time. With more, the last one would wait longer than an assistant does. */
const MAX_WAITING = 20

/** Share of the waiting places one address can take, so that it never leaves none for the others. */
const MAX_WAITING_PER_ADDRESS = 8

/**
 * A turn that takes longer is given up: it waits for a database that does not answer, and everybody else waits behind it.
 * A search itself ends long before, see the time limit of the solver.
 */
const MAX_TURN_MS = 30_000

/** The question is fine, but its turn cannot come now. The message reaches the assistant. */
export class SolverBusy extends Error {}

/**
 * Lets the tools that search for a timetable take turns. A search blocks the process, so between two of them the server
 * answers everybody else, and a single address cannot keep it busy for whole minutes.
 */
export class SolverQueue {
	private readonly used: RateLimit
	private last: Promise<unknown> = Promise.resolve()
	/** Address of every question that waits or is being answered. */
	private readonly waiting: string[] = []

	constructor(
		budgetMs = ADDRESS_BUDGET_MS,
		private readonly maxTurnMs = MAX_TURN_MS
	) {
		this.used = new RateLimit(budgetMs)
	}

	async run<T>(address: string, search: () => Promise<T>): Promise<T> {
		this.requireBudget(address)
		const ofAddress = this.waiting.filter(other => other === address).length
		if (this.waiting.length >= MAX_WAITING || ofAddress >= MAX_WAITING_PER_ADDRESS)
			throw new SolverBusy('Too many timetables are being searched for right now. Try again in a minute.')
		this.waiting.push(address)
		const turn = this.last.then(() => this.take(address, search)).finally(() => this.waiting.splice(this.waiting.indexOf(address), 1))
		this.last = turn.catch(() => undefined)
		return turn
	}

	private requireBudget(address: string): void {
		const seconds = this.used.wait(address, 1)
		if (seconds > 0) throw new SolverBusy(`The computing time for timetables is used up. Wait ${seconds} seconds and try again.`)
	}

	private async take<T>(address: string, search: () => Promise<T>): Promise<T> {
		await setImmediate()
		// Asked again: what the address asked for at the same time has been counted by now.
		this.requireBudget(address)
		const start = Date.now()
		const turnIsOver = new AbortController()
		try {
			const found = await Promise.race([
				search(),
				sleep(this.maxTurnMs, undefined, { signal: turnIsOver.signal }).then(() => {
					throw new SolverBusy('The course data did not answer in time. Try again in a minute.')
				})
			])
			this.used.count(address, Date.now() - start)
			return found
		} catch (error) {
			// A search that failed soon has waited for the database, not computed, and the next try must not be refused for it.
			// One that took the whole turn counts, or the same address could keep everybody waiting again and again.
			if (error instanceof SolverBusy) this.used.count(address, Date.now() - start)
			throw error
		} finally {
			turnIsOver.abort()
		}
	}
}
