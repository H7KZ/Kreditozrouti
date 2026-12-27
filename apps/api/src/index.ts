import '@api/telemetry'
import '@api/types'
import cluster from 'cluster'
import { once } from 'node:events'
import type { Server } from 'node:http'
import app from '@api/app'
import { scraper } from '@api/bullmq'
import { mysql, queueRedis, redis } from '@api/clients'
import Config, { assertConfig } from '@api/Config/Config'
import { logger } from '@api/logger'
import { registerOperationalMetrics } from '@api/operationalMetrics'
import { HealthService } from '@api/Services/HealthService'
import { SQLService } from '@api/Services/SQLService'
import { listen } from '@api/Utils/listen'
import { drainAndClose } from '@api/Utils/shutdown'

/** Two rounds of the router's check (`healthcheck.interval` in the compose file) and one second. */
const DRAIN_MS = Config.isEnvLocal() ? 0 : 5000
const CLOSE_MS = 10_000

const args = process.argv.slice(2)
const specifiedInstances = args.find(arg => !isNaN(Number(arg)))
const numWorkers = specifiedInstances ? parseInt(specifiedInstances) : 1

if (cluster.isPrimary && numWorkers > 1) {
	logger.info({ pid: process.pid }, 'api.cluster_primary_started')
	logger.info({ workers: numWorkers }, 'api.forking_workers')

	for (let i = 0; i < numWorkers; i++) {
		cluster.fork()
	}

	cluster.on('exit', worker => {
		logger.warn({ pid: worker.process.pid }, 'api.worker_died_restarting')
		cluster.fork()
	})
} else {
	startWorker()
}

async function startWorker(): Promise<void> {
	let server: Server | undefined
	let migration: Promise<void> | undefined

	const shutdown = async () => {
		if (HealthService.isStopping()) return
		if (!server) {
			// Nothing to lose yet, except a migration: one cut in half would have to be repaired by hand.
			HealthService.announceStop()
			logger.info('api.stopped_during_start')
			await migration?.catch(() => undefined)
			return process.exit(0)
		}
		logger.info('api.draining')
		await drainAndClose(server, { announce: () => HealthService.announceStop(), drainMs: DRAIN_MS, closeMs: CLOSE_MS })
		logger.info('api.shutdown')
		// Running jobs still need the database; an interrupted one would only be repeated after its lock expires.
		await scraper.closeWorkers()
		await mysql.destroy()
		redis.disconnect()
		queueRedis.disconnect()
		logger.info('api.stopped')
		process.exit(0)
	}

	process.on('SIGTERM', shutdown)
	process.on('SIGINT', shutdown)

	try {
		assertConfig(Config)

		await mysql.connection().execute(db => Promise.resolve(db))
		logger.info('mysql.connected')

		migration = SQLService.migrateToLatest()
		await migration
		logger.info('db.migrated')

		await SQLService.seedInitialData()
		logger.info('db.seeded')

		await queueRedis.ping()
		if (redis.status !== 'ready') await once(redis, 'ready')
		logger.info('redis.connected')

		await scraper.waitForQueues()
		logger.info('bullmq.ready')

		await scraper.schedulers()
		logger.info('bullmq.schedulers_configured')

		registerOperationalMetrics()

		server = await listen(app, Config.port)
		logger.info({ port: Config.port, env: Config.env }, 'api.started')

		// Last, so that no result meets the schema of the previous release and a start that fails leaves no job behind.
		scraper.startWorkers()

		// Node would end the process, and with it the requests of everybody else.
		process.on('unhandledRejection', error => logger.error({ err: error }, 'api.unhandled_rejection'))

		logger.info({ pid: process.pid }, 'api.worker_started')
	} catch (error) {
		logger.fatal({ err: error }, 'api.startup_failed')
		await mysql.destroy()
		redis.disconnect()
		queueRedis.disconnect()
		process.exit(1)
	}
}
