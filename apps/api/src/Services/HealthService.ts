import { sql } from 'kysely'
import { mysql, redis } from '@api/clients'

/** Well under the 10 seconds a health check or a person waits. Redis has a limit of its own. */
const MYSQL_TIMEOUT_MS = 3000

export type StoreState = 'up' | 'down'

export interface StoreStates {
	mysql: StoreState
	redis: StoreState
}

const stateOf = (check: Promise<unknown>): Promise<StoreState> =>
	check.then(
		() => 'up',
		() => 'down'
	)

function within(ms: number, check: Promise<unknown>): Promise<unknown> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms)
		check.then(resolve, reject).finally(() => clearTimeout(timer))
	})
}

let stopping = false
let current: Promise<StoreStates> | null = null

export const HealthService = {
	/** Asks both stores. Callers at the same time share one check, because anybody may ask. */
	storeStates(): Promise<StoreStates> {
		current ??= Promise.all([stateOf(within(MYSQL_TIMEOUT_MS, sql`select 1`.execute(mysql))), stateOf(redis.ping())])
			.then(([mysqlState, redisState]) => ({ mysql: mysqlState, redis: redisState }))
			.finally(() => {
				current = null
			})
		return current
	},

	/** From now on the router is told to send new requests elsewhere. */
	announceStop(): void {
		stopping = true
	},

	isStopping: () => stopping
}
