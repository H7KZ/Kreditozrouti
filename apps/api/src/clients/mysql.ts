import type { LogEvent } from 'kysely'
import type { Pool } from 'mysql2'
import { abandonReads, MYSQL_CONNECT_TIMEOUT_MS, MYSQL_READ_TIMEOUT_MS, mysqlPoolOptions } from '@kreditozrouti/core/db'
import { Kysely, MysqlDialect, ParseJSONResultsPlugin } from 'kysely'
import { createPool } from 'mysql2'
import Config from '@api/Config/Config'
import { Database } from '@api/Database/types'
import { logger } from '@api/logger'

function createClientPool(options: { connectionLimit?: number; readTimeoutMs: number }): Pool {
	const pool = createPool({
		...mysqlPoolOptions('api', Config.mysql.uri),
		...(options.connectionLimit ? { connectionLimit: options.connectionLimit } : {}),
		timezone: 'Z',
		connectTimeout: MYSQL_CONNECT_TIMEOUT_MS,
		waitForConnections: true, // Wait instead of immediate error
		queueLimit: 0, // Unlimited queue (or set to ~100)
		enableKeepAlive: true,
		keepAliveInitialDelay: 30_000 // 30 seconds
	} as any)

	// mysql2 has no pool option for session variables (passing one only logs a warning), so set them on every new connection.
	pool.on('connection', connection => {
		connection.query(`SET SESSION transaction_isolation = 'READ-COMMITTED', max_execution_time = ${options.readTimeoutMs}`, err => {
			if (err) logger.error({ err }, 'db.session_init_failed')
		})
	})
	return pool
}

/** An exception in here would replace the error of the query. */
function logQuery(event: LogEvent): void {
	if (event.level === 'error') {
		logger.error({ err: event.error, sql: event.query.sql }, 'db.query_error')
	} else if (event.queryDurationMillis > 500) {
		logger.warn({ duration_ms: event.queryDurationMillis, sql: event.query.sql.slice(0, 200) }, 'db.slow_query')
	}
}

/** Kysely instance for type-safe MySQL interactions. */
export const mysql = new Kysely<Database>({
	dialect: new MysqlDialect({ pool: abandonReads(createClientPool({ readTimeoutMs: MYSQL_READ_TIMEOUT_MS })) }),
	plugins: [new ParseJSONResultsPlugin()],
	log: logQuery
})

/**
 * One connection without a time limit, for the migrations: the lock that keeps two starting processes apart is a read that
 * waits until the other one is done. Close it after use. It logs nothing, because repeating an index is an expected error.
 */
export function connectForMigrations(): Kysely<Database> {
	return new Kysely<Database>({
		dialect: new MysqlDialect({ pool: createClientPool({ connectionLimit: 1, readTimeoutMs: 0 }) }),
		plugins: [new ParseJSONResultsPlugin()]
	})
}
