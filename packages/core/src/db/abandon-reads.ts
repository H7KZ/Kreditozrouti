import type { MysqlPool, MysqlPoolConnection } from 'kysely'

/** Longest a new connection may take. Together with one read it ends before the 10 seconds a browser or an assistant waits. */
export const MYSQL_CONNECT_TIMEOUT_MS = 3000

/** Longest a read may run in the server. Set it as `max_execution_time` of every connection: such a read leaves its connection usable. */
export const MYSQL_READ_TIMEOUT_MS = 4000

/** For reads the server does not end itself: behind a table lock, or when it stopped answering. */
const READ_ABANDON_MS = MYSQL_READ_TIMEOUT_MS + 500

/**
 * The pool as Kysely uses it, with reads that are given up when no answer comes. The connection of such a read is closed and
 * not returned to the pool: the next query on it would wait behind the unanswered one. Writes wait as long as they need.
 */
export function abandonReads(pool: MysqlPool): MysqlPool {
	return {
		getConnection: callback => {
			pool.getConnection((error, connection) => callback(error, error ? connection : limitReads(connection)))
		},
		end: callback => pool.end(callback)
	}
}

function limitReads(connection: MysqlPoolConnection): MysqlPoolConnection {
	return {
		config: connection.config,
		threadId: connection.threadId,
		connect: callback => connection.connect(callback),
		destroy: () => connection.destroy(),
		release: () => connection.release(),
		query: (sql, parameters, callback) => {
			if (!callback || !/^\s*select\b/i.test(sql)) return connection.query(sql, parameters, callback)

			// The driver's own limit starts when the query is sent, so never for one that waits behind an unanswered command.
			let isAnswered = false
			const answer: typeof callback = (error, result) => {
				if (isAnswered) return
				isAnswered = true
				clearTimeout(timer)
				callback(error, result)
			}
			const timer = setTimeout(() => {
				connection.destroy()
				answer(Object.assign(new Error('MySQL did not answer the query in time'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT', fatal: true }), [])
			}, READ_ABANDON_MS)
			return connection.query(sql, parameters, answer)
		}
	}
}
