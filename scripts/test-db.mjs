#!/usr/bin/env node
/**
 * Runs a command against a throwaway MySQL and Redis (docker-compose.testdb.yml) and removes both afterwards, also after
 * a failure or Ctrl+C. Without a command it runs the database tests of the api and the scraper. Needs Docker and a build.
 *
 *   pnpm test:db                                      build, then the tests
 *   node scripts/test-db.mjs [command ...]            any command, with the variables below in its environment
 *
 * Every variable that could lead the api to a real service is set to empty here, because it also reads the developer's
 * own env file and an unset one would be taken from there.
 */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { constants } from 'node:os'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PROJECT = `kreditozrouti-testdb-${randomBytes(3).toString('hex')}`
const PASSWORD = 'testdb'

const stackEnv = {
	...process.env,
	TESTDB_PROJECT: PROJECT,
	MYSQL_USER: 'app',
	MYSQL_PASSWORD: PASSWORD,
	MYSQL_ROOT_PASSWORD: PASSWORD,
	MYSQL_DATABASE: 'kreditozrouti',
	REDIS_PASSWORD: PASSWORD
}

/** Without the empty env file Compose would load the developer's own. Its warnings are about services not started here. */
function compose(...args) {
	const command = ['compose', '--env-file', process.platform === 'win32' ? 'NUL' : '/dev/null', '-p', PROJECT, '-f', 'docker-compose.testdb.yml', ...args]
	const result = spawnSync('docker', command, { cwd: ROOT, env: stackEnv, encoding: 'utf8' })
	if (result.status !== 0)
		throw new Error(`docker compose ${args.join(' ')} failed:\n${result.error ?? result.stderr.replace(/^time=.*level=warning.*\n/gm, '')}`)
	return result.stdout.trim()
}

function run() {
	const env = {
		...stackEnv,
		// Not the zone of the database, so a time read in the wrong one shows, on every machine.
		TZ: 'Europe/Prague',
		ENV: 'local',
		MYSQL_URI: `mysql://root:${PASSWORD}@${compose('port', 'mysql', '3306')}/kreditozrouti`,
		REDIS_URI: `redis://${compose('port', 'redis', '6379')}`,
		API_STUDOLOG_KEY: '',
		DISCORD_BUG_WEBHOOK_URL: '',
		OTEL_EXPORTER_OTLP_ENDPOINT: ''
	}
	const start = ([command, ...args], cwd) => {
		const { status, signal, error } = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
		if (error) throw error
		return status ?? 128 + constants.signals[signal]
	}
	if (process.argv.length > 2) return start(process.argv.slice(2), ROOT)
	const tests = [process.execPath, 'node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.db.config.ts']
	return start(tests, `${ROOT}/apps/api`) || start(tests, `${ROOT}/apps/scraper`)
}

// The child gets the same Ctrl+C. Staying alive until it has ended is what lets the containers be removed.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => undefined)

try {
	console.log(`[test-db] starting ${PROJECT}`)
	compose('up', '-d', '--wait')
	process.exitCode = run()
} catch (error) {
	console.error(`[test-db] ERROR: ${error.message}`)
	process.exitCode = 1
} finally {
	stackEnv.COMPOSE_PROFILES = '*'
	compose('down', '--volumes', '--timeout', '5')
	console.log(`[test-db] removed ${PROJECT}`)
}
