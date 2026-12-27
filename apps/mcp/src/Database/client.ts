import type { Database as DB } from '@kreditozrouti/types'
import { Kysely, MysqlDialect } from 'kysely'
import { createPool } from 'mysql2'
import { abandonReads, MYSQL_CONNECT_TIMEOUT_MS, MYSQL_READ_TIMEOUT_MS, mysqlPoolOptions } from '@kreditozrouti/core/db'
import Config from '@mcp/Config/Config'
import { logger } from '@mcp/Logger/logger'

const pool = createPool({ ...mysqlPoolOptions('mcp', Config.mysqlUri), connectTimeout: MYSQL_CONNECT_TIMEOUT_MS })

pool.on('connection', connection => {
	connection.query(`SET SESSION max_execution_time = ${MYSQL_READ_TIMEOUT_MS}`, error => {
		if (error) logger.error({ err: error }, 'db.session_init_failed')
	})
})

export const db = new Kysely<DB>({ dialect: new MysqlDialect({ pool: abandonReads(pool) }) })
