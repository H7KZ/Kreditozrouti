import type { ScraperRequestJob, ScraperResponseJob } from '@kreditozrouti/types'
import type { ConnectionOptions } from 'bullmq'
import { flushCompletedHours } from '@kreditozrouti/core/partner-api'
import {
	ScraperInSISAcademicSchedulesRequestScheduler,
	ScraperInSISCatalogRequestScheduler,
	ScraperInSISFacultyTimetablesRequestScheduler,
	ScraperInSISGapSweeperScheduler,
	ScraperInSISStudyPlansRequestScheduler,
	ScraperRequestJobOptions,
	ScraperRequestQueue,
	ScraperResponseQueue
} from '@kreditozrouti/core/queue'
import { Queue, Worker } from 'bullmq'
import { BullMQOtel } from 'bullmq-otel'
import { queueRedis } from '@api/clients'
import Config from '@api/Config/Config'
import ScraperResponseHandler from '@api/Handlers/ScraperResponseHandler'
import RefreshStudologRatingsJob from '@api/Jobs/RefreshStudologRatingsJob'
import { logger } from '@api/logger'
import { collectQueueCounts, instrumentWorker } from '@api/metrics'
import { MysqlUsageSink, pruneUsage } from '@api/Services/Partner/MysqlUsageSink'
import { RedisUsageCounterStore } from '@api/Services/Partner/RedisUsageCounterStore'
import { finishCacheFlushes } from '@api/Services/ResponseCacheService'

// Queue & Worker Setup

const bullmqTelemetry = new BullMQOtel({ tracerName: 'kreditozrouti-api' })

// bullmq@6's Queue leaks its defaulted DefaultNameType generic across the module
// boundary, which makes Queue.add(name, ...) reject a plain string name at every
// call site. Pin the generics via a cast so the exported queue type is fully
// resolved. The connection cast bridges ioredis's RedisOptions and bullmq's own
// vendored RedisOptions, which are structurally incompatible in v6.
const scraperRequestQueue = new Queue<ScraperRequestJob>(ScraperRequestQueue, {
	connection: queueRedis.options as ConnectionOptions,
	telemetry: bullmqTelemetry,
	defaultJobOptions: { ...ScraperRequestJobOptions, removeOnComplete: { count: 100 } }
}) as Queue<ScraperRequestJob, unknown, string, ScraperRequestJob, unknown, string>

const scraperResponseQueue = new Queue<ScraperResponseJob>(ScraperResponseQueue, {
	connection: queueRedis.options as ConnectionOptions,
	telemetry: bullmqTelemetry
}) as Queue<ScraperResponseJob, unknown, string, ScraperResponseJob, unknown, string>

const scraperResponseWorker = new Worker<ScraperResponseJob>(ScraperResponseQueue, ScraperResponseHandler, {
	connection: queueRedis.options as ConnectionOptions,
	telemetry: bullmqTelemetry,
	autorun: false,
	concurrency: 2,
	maxStalledCount: 2 // allow 2 stall recoveries before permanent failure
})

// Somebody may be watching this course refresh; the scraper reports only the failures of its own side.
scraperResponseWorker.on('failed', job => {
	// Set only once BullMQ gives up, so not while there are attempts left.
	if (!job?.finishedOn || job.data.type !== 'InSIS:Course') return
	const courseId = job.data.course_id
	queueRedis.publish(`course:updated:${courseId}`, JSON.stringify({ status: 'failed', courseId })).catch((error: unknown) => {
		logger.warn({ err: error, course_id: courseId }, 'scrape.refresh_failure_not_published')
	})
})

// Partner API usage: counters live in Redis per hour and are moved to MySQL by this hourly job. A queue of
// its own (not the scraper response queue) so it never competes with scrape results. Two jobs at once would count
// the same hour twice, so `schedulers` allows the queue one job in all replicas together.
const PartnerUsageFlushQueue = 'partner-usage-flush'
const PartnerUsageFlushScheduler = 'partner-usage-flush-hourly'

const partnerUsageQueue = new Queue(PartnerUsageFlushQueue, {
	connection: queueRedis.options as ConnectionOptions,
	telemetry: bullmqTelemetry
})

const partnerUsageWorker = new Worker(
	PartnerUsageFlushQueue,
	async () => {
		const rows = await flushCompletedHours(RedisUsageCounterStore, MysqlUsageSink)
		const pruned = await pruneUsage()
		logger.info({ rows, pruned }, 'partner.usage_flushed')
	},
	{ connection: queueRedis.options as ConnectionOptions, telemetry: bullmqTelemetry, autorun: false, concurrency: 1 }
)

// Studolog ratings: a few lookups every minute. A queue of its own with concurrency 1, so runs never overlap in a replica.
const StudologRefreshQueue = 'studolog-refresh'
const StudologRefreshScheduler = 'studolog-refresh-every-minute'

const studologQueue = new Queue(StudologRefreshQueue, {
	connection: queueRedis.options as ConnectionOptions,
	telemetry: bullmqTelemetry
})

const studologWorker = new Worker(StudologRefreshQueue, RefreshStudologRatingsJob, {
	connection: queueRedis.options as ConnectionOptions,
	telemetry: bullmqTelemetry,
	autorun: false,
	concurrency: 1
})

// bullmq_job_count for both queues is reported here only, so the scraper replicas never double it.
collectQueueCounts([scraperRequestQueue, scraperResponseQueue, partnerUsageQueue, studologQueue])

/** The response queue has no default attempts, and a database that is away for some minutes must not cost a day's scrape. */
const scheduledResponseOptions = {
	attempts: 5,
	backoff: { type: 'exponential', delay: 60_000 },
	removeOnComplete: true,
	removeOnFail: { age: 86_400, count: 5000 }
}

const workers = [scraperResponseWorker, partnerUsageWorker, studologWorker]
for (const worker of workers) instrumentWorker(worker)

// Exported BullMQ Object

const scraper = {
	queue: {
		request: scraperRequestQueue,
		response: scraperResponseQueue
	},

	worker: {
		response: scraperResponseWorker
	},

	/** What runs by itself, over all queues. */
	async listSchedulers() {
		const queues = [scraperRequestQueue, scraperResponseQueue, partnerUsageQueue, studologQueue]
		return (await Promise.all(queues.map(queue => queue.getJobSchedulers()))).flat()
	},

	async waitForQueues() {
		await scraper.queue.request.waitUntilReady()
		logger.info('bullmq.request_queue_ready')

		await scraper.queue.response.waitUntilReady()
		logger.info('bullmq.response_queue_ready')

		await scraper.worker.response.waitUntilReady()
		logger.info('bullmq.response_worker_ready')
	},

	/** Takes jobs from now on. The workers do not start by themselves, because their jobs need the migrated schema. */
	startWorkers() {
		for (const worker of workers) worker.run().catch((error: Error) => worker.emit('error', error))
	},

	/** Waits for the running jobs and stops taking new ones. */
	async closeWorkers() {
		await Promise.all(workers.map(worker => worker.close()))
		await finishCacheFlushes()
	},

	async schedulers() {
		if (!Config.isEnvProduction()) return

		// Academic Schedules: daily at 1 AM year-round
		await scraper.queue.request.upsertJobScheduler(
			ScraperInSISAcademicSchedulesRequestScheduler,
			{ pattern: '0 1 * * *' },
			{
				name: 'InSIS Academic Schedules Request (daily at 1 AM)',
				data: {
					type: 'InSIS:AcademicSchedules' as const
				},
				opts: { removeOnComplete: true, removeOnFail: { age: 86_400, count: 5000 } }
			}
		)

		// Both were once scheduled on the request queue with a payload frozen at startup. Remove those, or they keep firing.
		await scraper.queue.request.removeJobScheduler(ScraperInSISStudyPlansRequestScheduler)
		await scraper.queue.request.removeJobScheduler(ScraperInSISCatalogRequestScheduler)

		// Daily all year: the job itself decides from the academic calendar whether a registration is near.
		// Study plans go first, because the catalog scrape only takes courses that some plan lists.
		await scraper.queue.response.upsertJobScheduler(
			ScraperInSISStudyPlansRequestScheduler,
			{ pattern: '0 2 * * *' },
			{
				name: 'InSIS Study Plans Scrape Check (daily at 2 AM)',
				data: { type: 'InSIS:RegistrationScrape' as const, target: 'study_plans' as const },
				opts: scheduledResponseOptions
			}
		)

		await scraper.queue.response.upsertJobScheduler(
			ScraperInSISCatalogRequestScheduler,
			{ pattern: '0 3 * * *' },
			{
				name: 'InSIS Catalog Scrape Check (daily at 3 AM)',
				data: { type: 'InSIS:RegistrationScrape' as const, target: 'catalog' as const },
				opts: scheduledResponseOptions
			}
		)

		// Faculty Timetables: weekly on Sunday at midnight, year-round
		await scraper.queue.request.upsertJobScheduler(
			ScraperInSISFacultyTimetablesRequestScheduler,
			{ pattern: '0 0 * * 0' },
			{
				name: 'InSIS Faculty Timetables Request (weekly Sunday midnight)',
				data: {
					type: 'InSIS:FacultyTimetables' as const
				},
				opts: { removeOnComplete: true, removeOnFail: { age: 86_400, count: 5000 } }
			}
		)

		// Gap Sweep: every 4 hours year-round (0:00, 4:00, 8:00, 12:00, 16:00, 20:00).
		// Finds study plan courses with no row for the period being planned and triggers a targeted catalog scrape.
		await scraper.queue.response.upsertJobScheduler(
			ScraperInSISGapSweeperScheduler,
			{ pattern: '0 */4 * * *' },
			{
				name: 'InSIS Gap Sweep (at 0:00, 4:00, 8:00, 12:00, 16:00, 20:00)',
				data: { type: 'InSIS:GapSweep' as const },
				opts: scheduledResponseOptions
			}
		)

		// Partner usage flush: hourly at :05, so the hour that just ended is complete.
		await partnerUsageQueue.setGlobalConcurrency(1)
		await partnerUsageQueue.upsertJobScheduler(
			PartnerUsageFlushScheduler,
			{ pattern: '5 * * * *' },
			{ name: 'Partner usage flush (hourly at :05)', data: {}, opts: { removeOnComplete: true, removeOnFail: { age: 86_400, count: 5000 } } }
		)

		await studologQueue.upsertJobScheduler(
			StudologRefreshScheduler,
			{ pattern: '* * * * *' },
			{ name: 'Studolog ratings refresh (every minute)', data: {}, opts: { removeOnComplete: true, removeOnFail: { age: 86_400, count: 100 } } }
		)

		logger.info('bullmq.schedulers_configured')
	}
}

export { scraper }
