/**
 * Starts the site for the browser suite: a fresh database with the courses from `seed/courses.json`, the built API and
 * the built web app. Needs `docker compose -f docker-compose.isolated.yml up -d` and a build with `VITE_API_URL=/api`.
 *
 *   node e2e/stack.mjs [--port 47190]
 *
 * The API listens on the next port. Everything else about it (no scraper, no Studolog, no Discord) is in `api.mjs`.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { port: { type: 'string', default: '47190' }, root: { type: 'string', default: '.' } } })
const port = Number(values.port)
const fromApi = createRequire(resolve('apps/api/package.json'))
const mysql = fromApi('mysql2/promise')
const { Redis } = fromApi('ioredis')

const DATABASE = 'kreditozrouti_e2e'
const REDIS_DB = 5

for (const file of ['apps/api/dist/apps/api/src/index.js', 'apps/web/dist/index.html']) {
	if (!existsSync(resolve(values.root, file))) throw new Error(`${file} is missing: build with VITE_API_URL=/api first`)
}

// Another server on one of the ports would answer in place of the one started here.
for (const taken of [port, port + 1]) {
	if (await fetch(`http://127.0.0.1:${taken}/`).catch(() => null)) throw new Error(`Port ${taken} is in use: choose another one with --port or E2E_PORT`)
}

const connect = database =>
	mysql.createConnection({ host: '127.0.0.1', port: Number(process.env.ISOLATED_MYSQL_PORT ?? 47306), user: 'root', password: 'root', database })

const admin = await connect()
await admin.query(`DROP DATABASE IF EXISTS ${DATABASE}`)
await admin.query(`CREATE DATABASE ${DATABASE} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
await admin.end()

const redis = new Redis({ host: '127.0.0.1', port: Number(process.env.ISOLATED_REDIS_PORT ?? 47379), db: REDIS_DB })
await redis.flushdb()
redis.disconnect()

const children = []
const run = args => {
	const child = spawn(process.execPath, args, { stdio: 'inherit' })
	child.on('exit', code => stop(code ?? 1))
	children.push(child)
}
function stop(code) {
	// On Windows, killing the starter leaves the API it started behind.
	for (const child of children) process.platform === 'win32' ? spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']) : child.kill()
	process.exit(code)
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0))

try {
	run(['e2e/api.mjs', '--root', values.root, '--port', String(port + 1), '--web', String(port), '--database', DATABASE, '--redis-db', String(REDIS_DB)])
	// The API creates the tables, so the data can only follow once it answers.
	for (let tries = 0; ; tries++) {
		const ready = await fetch(`http://127.0.0.1:${port + 1}/ready`).catch(() => null)
		if (ready?.ok) break
		if (tries > 120) throw new Error('The API did not start')
		await sleep(500)
	}

	const db = await connect(DATABASE)
	await db.query('SET FOREIGN_KEY_CHECKS = 0')
	const seed = JSON.parse(readFileSync('e2e/seed/courses.json', 'utf8'))
	for (const [table, rows] of Object.entries(seed)) {
		const columns = [...new Set(rows.flatMap(Object.keys))]
		for (let i = 0; i < rows.length; i += 200) {
			const part = rows
				.slice(i, i + 200)
				.map(row => columns.map(column => (row[column] && typeof row[column] === 'object' ? JSON.stringify(row[column]) : (row[column] ?? null))))
			await db.query(`INSERT INTO ${table} (${columns.map(column => `\`${column}\``).join(', ')}) VALUES ?`, [part])
		}
	}
	await db.end()

	run(['e2e/server.mjs', '--ratings', '--dist', resolve(values.root, 'apps/web/dist'), '--port', String(port), '--api', `http://127.0.0.1:${port + 1}`])
} catch (error) {
	// What was started would keep its port, and the next run could not start.
	console.error(error)
	stop(1)
}
