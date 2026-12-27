/**
 * Runs the built API against the isolated MySQL and Redis (docker-compose.isolated.yml).
 *
 *   node e2e/api.mjs [--root .] [--port 47080] [--web 47173] [--redis-db 0]
 *
 * The keys for Studolog and Discord are always empty and there is no scraper, so nothing here can call an outside
 * service: a course refresh only puts a job into a queue that nobody reads.
 */
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
	options: {
		root: { type: 'string', default: '.' },
		port: { type: 'string', default: '47080' },
		web: { type: 'string', default: '47173' },
		database: { type: 'string', default: 'kreditozrouti' },
		'redis-db': { type: 'string', default: '0' }
	}
})

const mysqlPort = process.env.ISOLATED_MYSQL_PORT ?? '47306'
const redisPort = process.env.ISOLATED_REDIS_PORT ?? '47379'

const api = spawn(process.execPath, ['dist/apps/api/src/index.js'], {
	cwd: resolve(values.root, 'apps/api'),
	stdio: 'inherit',
	env: {
		PATH: process.env.PATH,
		SystemRoot: process.env.SystemRoot,
		ENV: 'local',
		NODE_ENV: 'production',
		LOG_LEVEL: 'warn',
		OTEL_SDK_DISABLED: 'true',
		API_PORT: values.port,
		API_URI: `http://localhost:${values.web}/api`,
		API_DOMAIN: 'localhost',
		API_ALLOWED_ORIGINS: `http://localhost:${values.web}`,
		API_COMMAND_TOKEN: 'local',
		API_STUDOLOG_KEY: '',
		DISCORD_BUG_WEBHOOK_URL: '',
		WEB_URI: `http://localhost:${values.web}`,
		MYSQL_URI: `mysql://root:root@127.0.0.1:${mysqlPort}/${values.database}`,
		REDIS_URI: `redis://127.0.0.1:${redisPort}/${values['redis-db']}`
	}
})

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => api.kill(signal))
api.on('exit', code => process.exit(code ?? 1))
