import pino from 'pino'
import { serializeError } from './serializeError.js'

/** Pino logger with ISO timestamps and upper-case levels; `debug` outside production, `info` in production. */
export function createLogger(options: { service: string; env: string }, destination: pino.DestinationStream = pino.destination(1)): pino.Logger {
	const isProduction = options.env === 'production' || options.env === 'prod'
	return pino(
		{
			level: isProduction ? 'info' : 'debug',
			base: { service: options.service, env: options.env },
			serializers: { err: (err: unknown) => serializeError(err) },
			formatters: {
				level: label => ({ level: label.toUpperCase() })
			},
			timestamp: pino.stdTimeFunctions.isoTime
		},
		destination
	)
}

/** The BullMQ job fields the job logger reads. */
export interface JobShape {
	id?: string
	name?: string
	attemptsMade?: number
}

/** Wraps a job handler to log `job.completed` or `job.failed` with its duration; errors are rethrown. */
export function withJobLogger<T extends JobShape>(queueName: string, handler: (job: T) => Promise<void>, parentLogger: pino.Logger): (job: T) => Promise<void> {
	return async (job: T) => {
		const jobLog = parentLogger.child({
			context: 'job',
			queue: queueName,
			job_id: job.id ?? 'unknown',
			job_name: job.name ?? queueName,
			attempt: (job.attemptsMade ?? 0) + 1
		})
		const start = Date.now()
		try {
			await handler(job)
			jobLog.info({ duration_ms: Date.now() - start }, 'job.completed')
		} catch (error) {
			jobLog.error({ duration_ms: Date.now() - start, err: error }, 'job.failed')
			throw error
		}
	}
}
