import type { NextFunction, Request, Response } from 'express'
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client'
import Config from '@api/Config/Config'

/**
 * Prometheus metrics. Names, labels and buckets are the monitoring contract shared with
 * deployment/observability (rules, promtool tests, dashboards) and with the Ohlidame stack, so
 * renaming one here silently blanks a panel or disarms an alert there. Everything is
 * in-process: nothing is mirrored through Redis.
 */
const register = new Registry()

collectDefaultMetrics({ register })

/** Includes 0.5, 1 and 2 so every latency SLO bound is an exact `le` bucket. */
const HTTP_BUCKETS = [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 120]

/** Every state `Queue.getJobCounts()` reports, in BullMQ's own vocabulary. */
const BULLMQ_STATES = ['waiting', 'active', 'delayed', 'prioritized', 'waiting-children', 'completed', 'failed'] as const

const WORKER_BUCKETS = [0.1, 0.5, 1, 5, 15, 30, 60, 120, 300, 900]

/** A request carrying any of these came through Traefik or Cloudflare. */
const PROXY_HEADERS = ['x-real-ip', 'x-forwarded-for', 'cf-connecting-ip', 'cf-ray']

new Gauge({
	name: 'app_build_info',
	help: 'Always 1; labels carry the running build',
	labelNames: ['app', 'version', 'commit'] as const,
	registers: [register]
}).set({ app: 'api', version: Config.build.version, commit: Config.build.commit }, 1)

const httpDuration = new Histogram({
	name: 'http_server_request_duration_seconds',
	help: 'HTTP server request duration in seconds',
	labelNames: ['method', 'route', 'status_code'] as const,
	buckets: HTTP_BUCKETS,
	registers: [register]
})

/**
 * Partner API traffic. Separate from the contract histogram above on purpose: consumers are issued by hand
 * so `consumer` stays a handful of values, and `route` is always a route template, never an id.
 */
const partnerRequests = new Counter({
	name: 'api_consumer_requests_total',
	help: 'Partner API requests by consumer, route template and status class',
	labelNames: ['consumer', 'route', 'status_class'] as const,
	registers: [register]
})

/** Requests let through unmetered because the quota store failed (fail open). Nothing else shows that quotas were not enforced, so alert on a sustained rate. */
const quotaStoreErrors = new Counter({
	name: 'api_quota_store_errors_total',
	help: 'Partner API quota checks skipped because the quota store was unavailable',
	registers: [register]
})

export function recordQuotaStoreError(): void {
	quotaStoreErrors.inc()
}

const studologResponses = new Counter({
	name: 'studolog_responses_total',
	help: 'Answers from Studolog by HTTP status',
	labelNames: ['status'] as const,
	registers: [register]
})
// Exported from the start, so that the first refusal of our key already is an increase.
for (const status of ['401', '403']) studologResponses.inc({ status }, 0)

export function recordStudologResponse(status: number): void {
	studologResponses.inc({ status: String(status) })
}

const catalogListings = new Counter({
	name: 'catalog_listings_total',
	help: 'Complete catalog listings of a period, by outcome: compared with the stored courses, or refused because too many of them were missing',
	labelNames: ['outcome'] as const,
	registers: [register]
})
for (const outcome of ['compared', 'refused']) catalogListings.inc({ outcome }, 0)

export function recordCatalogListing(outcome: 'compared' | 'refused'): void {
	catalogListings.inc({ outcome })
}

export function recordPartnerRequest(consumer: string, route: string, status: number): void {
	partnerRequests.inc({ consumer, route, status_class: `${Math.floor(status / 100)}xx` })
}

export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
	if (req.path === '/metrics' || req.path === '/health') {
		return next()
	}
	const end = httpDuration.startTimer()
	res.on('finish', () => {
		// req.route only exists after Express matches a route, and req.route.path is
		// just the leaf pattern registered on that router - without the mount prefix
		// it collides across routers (e.g. every router's "/:id"). Prefix with
		// req.baseUrl so the label is the full mounted pattern. Unmatched requests
		// (404s, probes) have no req.route at all and share "unmatched" - low
		// cardinality is more important here than per-path 404 breakdowns.
		end({
			method: req.method,
			route: req.route?.path ? `${req.baseUrl}${req.route.path}` : 'unmatched',
			status_code: String(res.statusCode)
		})
	})
	next()
}

/** Answers 404 to anything that came through the proxy, so /api/metrics is never public. */
export async function metricsHandler(req: Request, res: Response): Promise<void> {
	if (PROXY_HEADERS.some(name => req.headers[name] !== undefined)) {
		res.status(404).end()
		return
	}
	res.set('Content-Type', register.contentType)
	res.send(await register.metrics())
}

/** Longest one question to a data store may take. Prometheus drops the whole page after 10 s, and with it every other metric. */
const STORE_ANSWER_MS = 3000

/** Rejects when a store gives no answer in time: a client waiting to reconnect to Redis keeps its commands forever. */
async function inTime<T>(ask: () => Promise<T>): Promise<T> {
	let timer: NodeJS.Timeout | undefined
	const timeout = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => reject(new Error('No answer from the data store in time')), STORE_ANSWER_MS)
	})
	try {
		return await Promise.race([ask(), timeout])
	} finally {
		clearTimeout(timer)
	}
}

/** `data_store_up{store}`: 1 when the store gave a usable answer to `probes[store]` at scrape time, otherwise 0. */
export function collectDataStores(probes: Record<'mysql' | 'redis', () => Promise<unknown>>): void {
	new Gauge({
		name: 'data_store_up',
		help: 'Whether MySQL answers queries and Redis accepts writes, asked at scrape time',
		labelNames: ['store'] as const,
		registers: [register],
		async collect() {
			await Promise.all(
				Object.entries(probes).map(async ([store, probe]) => {
					const up = await inTime(probe).then(
						() => 1,
						() => 0
					)
					this.set({ store }, up)
				})
			)
		}
	})
}

/** Memory use and limit of the Redis server, from the text its `INFO memory` returns. Left out when Redis does not answer. */
export function collectRedisMemory(info: () => Promise<string>): void {
	for (const [name, field, help] of [
		['redis_memory_used_bytes', 'used_memory', 'Memory Redis uses'],
		['redis_memory_max_bytes', 'maxmemory', 'Memory limit of Redis, 0 when there is none']
	] as const) {
		new Gauge({
			name,
			help,
			registers: [register],
			async collect() {
				const text = await inTime(info).catch(() => '')
				const value = new RegExp(`^${field}:(\\d+)`, 'm').exec(text)?.[1]
				if (value === undefined) this.remove()
				else this.set(Number(value))
			}
		})
	}
}

/** How old the courses of one period are. */
interface PeriodAge {
	semester: string
	year: number
	/** Half of the period's courses were scraped after this moment. Null when it has none. */
	medianScrapedAt: Date | null
}

/**
 * `catalog_median_scrape_timestamp_seconds{semester,year}` for the periods whose registration is near or open; nothing
 * between registrations, when no daily scrape is expected. The median, because a visitor who refreshes one course would
 * hide a failed scrape from the maximum, and one course gone from InSIS would hold the minimum back forever.
 */
export function collectCatalogAge(read: () => Promise<PeriodAge[]>): void {
	new Gauge({
		name: 'catalog_median_scrape_timestamp_seconds',
		help: 'Unix time in seconds after which half of the courses of an open registration period were scraped, 0 without courses',
		labelNames: ['semester', 'year'] as const,
		registers: [register],
		async collect() {
			const periods = await inTime(read).catch(() => [])
			this.reset()
			for (const { semester, year, medianScrapedAt } of periods) {
				this.set({ semester, year: String(year) }, (medianScrapedAt?.getTime() ?? 0) / 1000)
			}
		}
	})
}

/** The slice of a BullMQ `Queue` the collector reads. */
interface QueueLike {
	name: string
	getJobCounts(...types: string[]): Promise<Record<string, number>>
}

/**
 * `bullmq_job_count{queue,state}` for every queue, read at scrape time. Reported by the api
 * only (it holds both queues), so two scraper replicas never double the counts. A queue whose
 * Redis call fails is left out of that scrape rather than reported as zero.
 */
export function collectQueueCounts(queues: readonly QueueLike[]): void {
	new Gauge({
		name: 'bullmq_job_count',
		help: 'Number of jobs in the queue by state',
		labelNames: ['queue', 'state'] as const,
		registers: [register],
		async collect() {
			this.reset()
			await Promise.all(
				queues.map(async queue => {
					try {
						const counts = await inTime(() => queue.getJobCounts(...BULLMQ_STATES))
						for (const state of BULLMQ_STATES) this.set({ queue: queue.name, state }, counts[state] ?? 0)
					} catch {
						// Redis unreachable for this scrape: omit the queue.
					}
				})
			)
		}
	})
}

const workerJobs = new Counter({
	name: 'worker_jobs_total',
	help: 'Jobs finished by the worker, by outcome',
	labelNames: ['queue', 'job_name', 'outcome'] as const,
	registers: [register]
})

const workerJobDuration = new Histogram({
	name: 'worker_job_duration_seconds',
	help: 'Job processing time in seconds (processedOn to finishedOn)',
	labelNames: ['queue', 'job_name'] as const,
	buckets: WORKER_BUCKETS,
	registers: [register]
})

const workerLastSuccess = new Gauge({
	name: 'worker_last_success_timestamp_seconds',
	help: 'Unix time in seconds of the last successful job',
	labelNames: ['queue', 'job_name'] as const,
	registers: [register]
})

interface JobLike {
	name: string
	processedOn?: number
	finishedOn?: number
}

interface WorkerLike {
	name: string
	on(event: 'completed', listener: (job: JobLike) => void): unknown
	on(event: 'failed', listener: (job: JobLike | undefined) => void): unknown
}

/**
 * Feeds the worker metrics from BullMQ events. Alerts use `increase(worker_jobs_total{outcome="failure"})`,
 * never the retained failed-job count, so an old failure left in the failed set does not page forever.
 */
export function instrumentWorker(worker: WorkerLike): void {
	const observe = (job: JobLike): void => {
		if (job.processedOn && job.finishedOn && job.finishedOn >= job.processedOn) {
			workerJobDuration.observe({ queue: worker.name, job_name: job.name }, (job.finishedOn - job.processedOn) / 1000)
		}
	}
	worker.on('completed', job => {
		workerJobs.inc({ queue: worker.name, job_name: job.name, outcome: 'success' })
		workerLastSuccess.set({ queue: worker.name, job_name: job.name }, Date.now() / 1000)
		observe(job)
	})
	worker.on('failed', job => {
		// Set only once BullMQ gives up, so an attempt that is repeated is not a failed job.
		if (job && !job.finishedOn) return
		workerJobs.inc({ queue: worker.name, job_name: job?.name ?? 'unknown', outcome: 'failure' })
		if (job) observe(job)
	})
}
