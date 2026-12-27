import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mysqlConnectionOptions } from '@kreditozrouti/core/db'
import { createConnection } from 'mysql2/promise'
import { afterAll } from 'vitest'

const server = process.env.TESTDB_PROJECT ? process.env.MYSQL_URI : undefined
if (!server) throw new Error('These tests create and drop databases. Run them with `pnpm test:db`.')

/** Every test file gets an empty database of its own, set before the file imports the clients. */
const name = `test_${randomBytes(4).toString('hex')}`
const admin = await createConnection(mysqlConnectionOptions(server))
await admin.query(`CREATE DATABASE ${name}`)

const uri = new URL(server)
uri.pathname = `/${name}`
process.env.MYSQL_URI = uri.toString()

const { mysql, queueRedis, redis } = await import('@api/clients')
// It refuses commands until it is connected.
if (redis.status !== 'ready') await once(redis, 'ready')
await redis.flushall()

afterAll(async () => {
	await mysql.destroy()
	redis.disconnect()
	queueRedis.disconnect()
	await admin.query(`DROP DATABASE ${name}`)
	await admin.end()
	process.env.MYSQL_URI = server
})
