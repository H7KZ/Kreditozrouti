import { createServer } from 'node:http'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const world = vi.hoisted(() => ({
	log: [] as string[],
	migrate: () => Promise.resolve(),
	pingRedis: () => Promise.resolve('PONG'),
	/** The replaced `process.exit` ends nothing, so what still runs after it is held up at Redis. */
	hasExited: false
}))

vi.mock('bullmq', () => ({
	Queue: vi.fn(function () {
		return { waitUntilReady: () => Promise.resolve() }
	}),
	Worker: vi.fn(function (_queue: string, _job: unknown, options: { autorun?: boolean }) {
		const run = () => {
			world.log.push('takes jobs')
			return Promise.resolve()
		}
		if (options.autorun !== false) void run()
		return { on: vi.fn(), run, waitUntilReady: () => Promise.resolve(), close: () => Promise.resolve() }
	})
}))
vi.mock('bullmq-otel', () => ({ BullMQOtel: vi.fn() }))
vi.mock('@api/telemetry', () => ({}))
vi.mock('@api/app', async () => {
	const { default: express } = await import('express')
	return { default: express().get('/', (_req, res) => void res.end('ok')) }
})
vi.mock('@api/clients', () => ({
	mysql: { connection: () => ({ execute: () => Promise.resolve() }), destroy: () => Promise.resolve() },
	redis: { status: 'ready', disconnect: vi.fn() },
	queueRedis: { options: {}, ping: () => (world.hasExited ? new Promise(() => undefined) : world.pingRedis()), disconnect: vi.fn() }
}))
vi.mock('@api/Handlers/ScraperResponseHandler', () => ({ default: vi.fn() }))
vi.mock('@api/Jobs/RefreshStudologRatingsJob', () => ({ default: vi.fn() }))
vi.mock('@api/Services/Partner/MysqlUsageSink', () => ({}))
vi.mock('@api/Services/Partner/RedisUsageCounterStore', () => ({}))
vi.mock('@api/Services/ResponseCacheService', () => ({ finishCacheFlushes: vi.fn() }))
vi.mock('@api/operationalMetrics', () => ({ registerOperationalMetrics: vi.fn() }))
vi.mock('@api/logger', () => ({
	logger: { info: (...parts: unknown[]) => world.log.push(String(parts.at(-1))), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))
vi.mock('@api/Services/SQLService', () => ({
	SQLService: { migrateToLatest: () => world.migrate(), seedInitialData: () => new Promise(resolve => setImmediate(resolve)) }
}))

let port = 0
let exited: Promise<number>
let signals: Record<string, () => void>

/** A free port, or one that is taken when the server is left open. */
async function openPort(): Promise<Server> {
	const server = createServer().listen(0)
	await new Promise(resolve => server.once('listening', resolve))
	port = (server.address() as AddressInfo).port
	return server
}

function start(): void {
	vi.stubEnv('API_PORT', String(port))
	void import('../index')
}

/** The first start also loads the files of the app, so it gets the time a test has and no less. */
const said = (line: string) => vi.waitFor(() => expect(world.log).toContain(line), { timeout: 19_000 })

beforeEach(async () => {
	vi.resetModules()
	world.log.length = 0
	world.hasExited = false
	world.migrate = () => Promise.resolve()
	world.pingRedis = () => Promise.resolve('PONG')
	signals = {}
	vi.stubEnv('ENV', 'local')
	vi.stubEnv('MYSQL_URI', 'mysql://unused.invalid/unused')
	vi.stubEnv('REDIS_URI', 'redis://unused.invalid')

	const on = process.on.bind(process)
	vi.spyOn(process, 'on').mockImplementation((event, listener) => {
		if (event === 'SIGTERM') signals.SIGTERM = listener as () => void
		else if (event !== 'SIGINT' && event !== 'unhandledRejection') on(event, listener)
		return process
	})
	exited = new Promise(resolve => {
		vi.spyOn(process, 'exit').mockImplementation((code => {
			world.hasExited = true
			resolve(Number(code))
		}) as typeof process.exit)
	})
	const free = await openPort()
	await new Promise(resolve => free.close(resolve))
})
afterEach(() => {
	vi.restoreAllMocks()
	vi.unstubAllEnvs()
})

it('migrates, then listens, and takes jobs only after both', async () => {
	world.migrate = () => new Promise(resolve => setTimeout(resolve, 50))
	start()
	await said('api.worker_started')

	const order = ['db.migrated', 'api.started', 'takes jobs'].map(line => world.log.indexOf(line))
	expect(order).toEqual([...order].sort((a, b) => a - b))
	expect(world.log.filter(line => line === 'takes jobs')).toHaveLength(3)
	expect(await (await fetch(`http://127.0.0.1:${port}/`, { headers: { connection: 'close' } })).text()).toBe('ok')

	signals.SIGTERM()
	expect(await exited).toBe(0)
	expect(world.log).toContain('api.stopped')
})

it('ends without having taken a job when the migration fails', async () => {
	world.migrate = () => Promise.reject(new Error('Duplicate entry'))
	start()
	expect(await exited).toBe(1)
	expect(world.log).not.toContain('takes jobs')
	await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow()
})

it('ends without having taken a job when the port is taken', async () => {
	const other = await openPort()
	start()
	expect(await exited).toBe(1)
	expect(world.log).not.toContain('takes jobs')
	other.close()
})

it('finishes the migration when it is told to stop during one, and starts nothing', async () => {
	let finish = (): void => undefined
	world.migrate = () => new Promise(resolve => (finish = resolve))
	start()
	await said('mysql.connected')

	signals.SIGTERM()
	const early = await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 100, 'waiting'))])
	expect(early).toBe('waiting')
	finish()
	expect(await exited).toBe(0)
	// Until it waits at Redis, the rest of this start would go on in the next test.
	await said('db.seeded')
	expect(world.log).not.toContain('takes jobs')
})

it('stops at once when it is told to while it waits for Redis', async () => {
	world.pingRedis = () => new Promise(() => undefined)
	start()
	await said('db.seeded')

	signals.SIGTERM()
	expect(await exited).toBe(0)
	expect(world.log).not.toContain('takes jobs')
})

it('names every missing setting before it connects anywhere', async () => {
	vi.stubEnv('REDIS_URI', '')
	const { logger } = await import('@api/logger')
	const fatal = vi.spyOn(logger, 'fatal')
	port = NaN
	start()
	expect(await exited).toBe(1)
	expect(String((fatal.mock.calls[0] as unknown as [{ err: Error }])[0].err)).toMatch(/API_PORT.*REDIS_URI/)
	expect(world.log).not.toContain('mysql.connected')
})
