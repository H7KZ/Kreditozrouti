#!/usr/bin/env node
/**
 * Rehearses data loss with the scripts an operator would use: backs up a throwaway MySQL and Redis filled to about the size
 * of production, destroys the data in several ways, restores it and opens a share link that was made before. Prints how
 * long each step took. Needs Docker, Bash and a build; nothing outside its own containers is touched.
 *
 *   pnpm rehearse:restore
 */
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PROJECT = process.env.TESTDB_PROJECT
if (!PROJECT) throw new Error('Run `pnpm rehearse:restore`, which starts the servers.')

const COURSES = 2200
const PLANS = 750
const API_PORT = await freePort()
// Compose leaves services of a profile alone, also when it removes the rest.
process.env.COMPOSE_PROFILES = 'rehearsal'

const fromApi = createRequire(join(ROOT, 'apps/api/package.json'))
const mysql = fromApi('mysql2/promise')
const { Redis } = fromApi('ioredis')

const work = mkdtempSync(join(tmpdir(), 'restore-rehearsal-'))
const timings = []

function command(program, args, { output } = {}) {
	const file = output && openSync(output, 'w')
	const env = { ...process.env, BACKUP_COMPOSE_PROJECT: PROJECT, MSYS_NO_PATHCONV: '1' }
	const result = spawnSync(program, args, { cwd: ROOT, env, stdio: ['ignore', file ?? 'pipe', 'pipe'] })
	if (file) closeSync(file)
	if (result.status !== 0) throw new Error(`${program} ${args.join(' ')} failed: ${result.error ?? result.stderr}`)
	return result.stdout?.toString().trim() ?? ''
}
const compose = (...args) =>
	command('docker', ['compose', '--env-file', process.platform === 'win32' ? 'NUL' : '/dev/null', '-p', PROJECT, '-f', 'docker-compose.testdb.yml', ...args])
const produce = (component, output) => command('bash', ['-c', `set -Eeuo pipefail; source deployment/backup/components.sh; produce_${component}`], { output })
const restore = (component, file) => command('bash', ['deployment/backup/restore.sh', component, file.replaceAll('\\', '/')])

async function freePort() {
	const server = createServer().listen(0, '127.0.0.1')
	await once(server, 'listening')
	const { port } = server.address()
	server.close()
	return port
}

function expect(condition, message) {
	if (!condition) throw new Error(message)
}

async function timed(label, action) {
	const started = performance.now()
	const result = await action()
	const seconds = ((performance.now() - started) / 1000).toFixed(1)
	timings.push({ step: label, seconds })
	console.log(`[restore-rehearsal] OK: ${label} (${seconds} s)`)
	return result
}

/** Docker picks new ports whenever the containers are made again. */
async function connect() {
	const db = await mysql.createConnection({
		uri: `mysql://root:${process.env.MYSQL_ROOT_PASSWORD}@${compose('port', 'mysql', '3306')}/kreditozrouti`,
		allowPublicKeyRetrieval: true
	})
	const redis = new Redis(`redis://${compose('port', 'redis', '6379')}`, { password: process.env.REDIS_PASSWORD })
	return {
		db,
		redis,
		count: async table => Number((await db.query(`SELECT COUNT(*) AS n FROM ${table}`))[0][0].n),
		async close() {
			await db.end()
			redis.disconnect()
		}
	}
}

/** The built api. It creates the tables on its first start, as on a new server. */
async function startApi() {
	const env = {
		...process.env,
		NODE_NO_WARNINGS: '1',
		DOTENV_CONFIG_QUIET: 'true',
		API_PORT: String(API_PORT),
		MYSQL_URI: `mysql://root:${process.env.MYSQL_ROOT_PASSWORD}@${compose('port', 'mysql', '3306')}/kreditozrouti`,
		REDIS_URI: `redis://${compose('port', 'redis', '6379')}`
	}
	const child = spawn(process.execPath, ['dist/apps/api/src/index.js'], { cwd: join(ROOT, 'apps/api'), env, stdio: ['ignore', 'ignore', 'inherit'] })
	const stop = async () => {
		child.kill()
		if (child.exitCode === null && child.signalCode === null) await new Promise(resolve => child.once('exit', resolve))
	}
	for (let tries = 0; ; tries++) {
		const ready = await fetch(`http://127.0.0.1:${API_PORT}/ready`).catch(() => null)
		if (ready?.ok) return stop
		if (tries > 240 || child.exitCode !== null) {
			await stop()
			throw new Error('the api did not become ready')
		}
		await sleep(250)
	}
}

async function api(path, body) {
	const response = await fetch(`http://127.0.0.1:${API_PORT}${path}`, {
		method: body ? 'POST' : 'GET',
		headers: { 'content-type': 'application/json' },
		body: body && JSON.stringify(body)
	})
	return { status: response.status, body: await response.json() }
}

const WORDS = 'analýza trh podnik data model student ekonomie statistika práce projekt metoda systém účetnictví právo řízení'.split(' ')
const text = (seed, words) => Array.from({ length: words }, (_, index) => WORDS[(seed * 7 + index * index) % WORDS.length] + ((seed + index) % 97)).join(' ')

async function fill({ db, redis }) {
	for (let start = 0; start < COURSES; start += 100) {
		const rows = Array.from({ length: 100 }, (_, i) => start + i + 1).map(id => [
			id,
			`https://example.test/${id}`,
			`T${id}`,
			`Course ${id}`,
			text(id, 500),
			text(id + 1, 500),
			text(id + 2, 500)
		])
		await db.query('INSERT INTO insis_courses (id, url, ident, title, aims_of_the_course, course_contents, learning_outcomes) VALUES ?', [rows])
	}
	const plans = Array.from({ length: PLANS }, (_, index) => [index + 1, `https://example.test/plan/${index}`, `P-${index}`])
	await db.query('INSERT INTO insis_study_plans (id, url, ident) VALUES ?', [plans])
	for (const [id] of plans) {
		const links = Array.from({ length: 150 }, (_, index) => ((id * 13 + index) % COURSES) + 1).map(course => [
			id,
			course,
			`T${course}`,
			'faculty_specific',
			'compulsory'
		])
		await db.query('INSERT INTO insis_study_plans_courses (study_plan_id, course_id, course_ident, `group`, category) VALUES ?', [links])
	}
	await db.query("INSERT INTO studolog_ratings (ident, score) VALUES ('T1', 4.5)")
	for (let index = 0; index < 2000; index++) redis.set(`share:rehearsal${index}`, JSON.stringify([{ courseId: index }]), 'EX', 1000 + index)
	await redis.set('cache:rehearsal', 'x')
	await redis.set('share:ip:192.0.2.1', 1, 'EX', 600)
}

const unit = {
	courseId: 1,
	courseIdent: 'T1',
	courseTitle: 'Course 1',
	courseTitleCs: 'Course 1',
	courseTitleEn: 'Course 1',
	unitId: 1,
	unitType: 'lecture',
	slotId: 1,
	day: 'monday',
	timeFrom: 555,
	timeTo: 645
}
let stopApi

async function rehearse() {
	const sql = join(work, 'mysql.sql')
	const oldSql = join(work, 'old.sql')
	const rdb = join(work, 'dump.rdb')

	stopApi = await startApi()
	let servers = await connect()
	await timed('fill the servers', () => fill(servers))
	const link = `/share/${(await api('/share', { units: [unit] })).body.id}`
	const links = 2001
	const tables = ['insis_courses', 'insis_study_plans', 'insis_study_plans_courses', 'kysely_migration']
	const before = await Promise.all(tables.map(servers.count))

	const verify = async where => {
		const after = await Promise.all(tables.map(servers.count))
		expect(String(after) === String(before), `${where}: ${tables} have ${after} rows instead of ${before}`)
		expect((await servers.count('studolog_ratings')) === 0, `${where}: Studolog ratings came back`)
		expect((await servers.redis.keys('share:*')).filter(key => !key.startsWith('share:ip:')).length === links, `${where}: links are missing`)
		expect((await servers.redis.ttl('share:rehearsal1999')) > 2000, `${where}: a link lost its expiry`)
		const answer = await api(link)
		expect(answer.status === 200 && answer.body.units[0].courseIdent === 'T1', `${where}: the old share link answers ${answer.status}`)
		expect((await api('/courses', { limit: 1, title: `Course ${COURSES}` })).body.meta?.total !== 0, `${where}: the course search finds nothing`)
	}

	await timed('back up MySQL', () => produce('mysql', sql))
	await timed('back up Redis', () => produce('redis', rdb))
	console.log(`[restore-rehearsal] sizes: MySQL ${(statSync(sql).size / 1e6).toFixed(1)} MB, Redis ${(statSync(rdb).size / 1e6).toFixed(1)} MB`)
	expect(!readFileSync(sql, 'utf8').includes('INSERT INTO `studolog_ratings`'), 'the backup holds Studolog ratings')
	command(
		'docker',
		[
			'exec',
			compose('ps', '-q', 'mysql'),
			'sh',
			'-c',
			'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -uroot --single-transaction --databases "$MYSQL_DATABASE"'
		],
		{ output: oldSql }
	)
	expect(readFileSync(oldSql, 'utf8').includes('GLOBAL.GTID_PURGED'), 'the server no longer writes its history into a plain dump')

	const damage = async () => {
		await servers.db.query('DELETE FROM insis_study_plans_courses')
		await servers.db.query('DELETE FROM insis_courses')
		await servers.db.query('CREATE TABLE IF NOT EXISTS newer_than_the_backup (id INT)')
		await servers.redis.flushall()
		expect((await api(link)).status === 404, 'the data was not destroyed')
	}

	compose('up', '-d', 'api')
	const startOfWriter = () => command('docker', ['inspect', '--format', '{{.State.Running}} {{.State.StartedAt}}', compose('ps', '-aq', 'api')])
	const firstStart = startOfWriter()

	await damage()
	await timed('restore MySQL into the running server', () => restore('mysql', sql))
	expect(startOfWriter().startsWith('true') && startOfWriter() !== firstStart, 'the api container was not stopped for the restore and started after it')
	await timed('restore Redis into the running server', () => restore('redis', rdb))
	await verify('running servers')
	expect((await servers.db.query("SHOW TABLES LIKE 'newer_than_the_backup'"))[0].length === 0, 'a table newer than the backup stayed')
	expect((await servers.redis.exists('cache:rehearsal', 'share:ip:192.0.2.1')) === 0, 'more than the links came back')

	restore('mysql', sql)
	restore('redis', rdb)
	await verify('second restore in a row')
	console.log('[restore-rehearsal] OK: the same restore again')

	// The last statement of the broken copy fails, so everything before it is loaded and the writers are stopped.
	const broken = join(work, 'broken.sql')
	writeFileSync(
		broken,
		readFileSync(sql, 'utf8').replace(/\n-- Dump completed.*\s*$/, last => `\nNOT SQL;${last}`)
	)
	let failure = ''
	try {
		restore('mysql', broken)
	} catch (error) {
		failure = error.message
	}
	expect(
		failure.includes('loading stopped halfway') && startOfWriter().startsWith('false'),
		'a restore that broke halfway did not say so or left the writers running'
	)
	restore('mysql', sql)
	expect(startOfWriter().startsWith('true'), 'the api stayed stopped after the restore that followed a broken one')
	compose('stop', 'api')
	restore('mysql', sql)
	expect(startOfWriter().startsWith('false'), 'the restore started a container that somebody had stopped on purpose')
	compose('start', 'api')
	restore('redis', rdb)
	await verify('restore after a broken one')
	console.log('[restore-rehearsal] OK: a restore that broke halfway, then the same command again')

	await damage()
	restore('mysql', oldSql)
	await servers.db.query('DELETE FROM studolog_ratings')
	restore('redis', rdb)
	await verify('dump that sets the transaction history')
	console.log('[restore-rehearsal] OK: a dump that sets the transaction history')

	await servers.close()
	await stopApi()
	await timed('new servers after losing both volumes', () => {
		compose('down', '--volumes')
		compose('up', '-d', '--wait')
	})
	stopApi = await timed('first start of the api', startApi)
	servers = await connect()
	expect((await api(link)).status === 404, 'the new server is not empty')
	await timed('restore MySQL into the new server', () => restore('mysql', sql))
	await timed('restore Redis into the new server', () => restore('redis', rdb))
	await verify('new servers')

	await servers.close()
	await stopApi()
	compose('restart', 'mysql', 'redis')
	compose('up', '-d', '--wait')
	stopApi = await startApi()
	servers = await connect()
	await verify('after a restart of the restored servers')
	console.log('[restore-rehearsal] OK: everything is still there after a restart')
	await servers.close()
	console.table(timings)
}

try {
	await rehearse()
} catch (error) {
	console.error(`[restore-rehearsal] ERROR: ${error.message}`)
	process.exitCode = 1
} finally {
	await stopApi?.()
	rmSync(work, { recursive: true, force: true })
}
process.exit()
