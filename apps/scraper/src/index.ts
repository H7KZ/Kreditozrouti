import '@scraper/telemetry'
import cluster from 'cluster'
import scraper from '@scraper/bullmq'
import { redis } from '@scraper/clients'
import Config from '@scraper/Config/Config'
import { logger } from '@scraper/logger'
import { observeInSISBreaker, startMetricsServer } from '@scraper/metrics'
import { InSISBreakerService } from '@scraper/Services/InSISBreakerService'

const args = process.argv.slice(2)
const specifiedInstances = args.find(arg => !isNaN(Number(arg)))
const numWorkers = specifiedInstances ? parseInt(specifiedInstances) : 1

// Cluster management

if (cluster.isPrimary && numWorkers > 1) {
	logger.info({ pid: process.pid }, 'scraper.cluster_primary_started')
	logger.info({ workers: numWorkers }, 'scraper.forking_workers')

	for (let i = 0; i < numWorkers; i++) {
		cluster.fork()
	}

	cluster.on('exit', worker => {
		logger.warn({ pid: worker.process.pid }, 'scraper.worker_died_restarting')
		cluster.fork()
	})
} else {
	startWorker().then(() => {
		logger.info({ pid: process.pid }, 'scraper.worker_started')
	})
}

// Worker startup

async function startWorker(): Promise<void> {
	try {
		await redis.ping()
		logger.info('redis.connected')

		scraper.init()
		await scraper.waitForQueues()

		// One endpoint per process. In cluster mode (numWorkers > 1) the forks would share this port
		// and a scrape would reach a random fork, so keep one worker per container and scale with replicas.
		observeInSISBreaker(() => InSISBreakerService.state())
		startMetricsServer(Config.metricsPort)
		logger.info('scraper.ready')

		// Docker stops with SIGTERM: let the running job finish (its lock is renewed meanwhile), then
		// leave. A job that outlives stop_grace_period is picked up again as stalled.
		const shutdown = (): void => {
			logger.info('scraper.shutdown')
			void scraper.worker.request
				.close()
				.catch(err => logger.error({ err }, 'scraper.worker_close_failed'))
				.finally(() => {
					redis.disconnect()
					logger.info('scraper.stopped')
					process.exit(0)
				})
		}
		process.on('SIGTERM', shutdown)
		process.on('SIGINT', shutdown)
	} catch (error) {
		logger.fatal({ err: error }, 'scraper.startup_failed')
		redis.disconnect()
		process.exit(1)
	}
}
