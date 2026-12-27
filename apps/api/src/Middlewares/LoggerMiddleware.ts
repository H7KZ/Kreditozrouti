import { NextFunction, Request, Response } from 'express'
import LoggerAPIContext, { LoggerWideEvent } from '@api/Context/LoggerAPIContext'
import RequestContext from '@api/Context/RequestContext'
import { ErrorLogService } from '@api/Services/ErrorLogService'
import { redactPath } from '@api/Utils/redaction'
import { coarseNetwork } from '@api/Utils/visitorAddress'

/** A search body holds completed courses, blocked times and study plans, which say a lot about one student. */
const NEVER_LOGGED = ['body']

/** One log line and at most one entry in the error list per request. Mounted once, in `app.ts`. */
export default function LoggerMiddleware(req: Request, res: Response, next: NextFunction) {
	const request_id = crypto.randomUUID()
	const startTime = process.hrtime()

	const wideEvent: LoggerWideEvent = {
		request_id,
		method: req.method,
		path: redactPath(req.path),
		timestamp: new Date().toISOString(),
		environment: process.env.NODE_ENV ?? 'local'
	}

	res.locals.wideEvent = wideEvent
	res.setHeader('X-Request-Id', request_id)

	RequestContext.run(
		() => {
			res.on('finish', () => {
				const diff = process.hrtime(startTime)
				const duration_ms = (diff[0] * 1e9 + diff[1]) / 1e6

				// Merge anything controllers added via LoggerAPIContext.add(), then
				// re-assert status_code so a misbehaving controller cannot overwrite it
				Object.assign(wideEvent, RequestContext.get(), { duration_ms, status_code: res.statusCode })
				for (const field of NEVER_LOGGED) delete wideEvent[field]

				// Level-based routing, so production keeps every failure and slow request but drops routine ones:
				// - error  -> 5xx (always logged in production)
				// - warn   -> 4xx (always logged in production)
				// - info   -> slow requests >1s (always logged in production)
				// - debug  -> routine requests (dropped in production by level: 'info')
				if (res.statusCode >= 500) LoggerAPIContext.log.error(wideEvent, 'http.request')
				else if (res.statusCode >= 400) LoggerAPIContext.log.warn(wideEvent, 'http.request')
				else if (duration_ms > 1000) LoggerAPIContext.log.info(wideEvent, 'http.slow')
				else LoggerAPIContext.log.debug(wideEvent, 'http.request')

				if (res.statusCode < 400) return
				ErrorLogService.record({
					status: res.statusCode,
					method: wideEvent.method,
					path: wideEvent.path,
					ip: coarseNetwork(req.ip),
					duration_ms: Math.round(duration_ms),
					timestamp: wideEvent.timestamp
				}).catch(() => {
					// The log line above has it all; the list is a convenience.
				})
			})

			next()
		},
		{ request_id }
	)
}
