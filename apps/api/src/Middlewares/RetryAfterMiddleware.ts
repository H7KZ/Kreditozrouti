import { NextFunction, Request, Response } from 'express'

/** For answers that do not know better: long enough for a restart or a short queue, short enough to be worth waiting for. */
const DEFAULT_RETRY_AFTER_SECONDS = 10

/**
 * Every 429 and 503 says when to come back, whichever route or handler wrote it. A route that knows the time sets the header itself.
 * It has to happen when the head is written: only then is the status final.
 */
export default function RetryAfterMiddleware(_req: Request, res: Response, next: NextFunction): void {
	const writeHead = res.writeHead.bind(res) as (...args: unknown[]) => Response
	res.writeHead = ((...args: unknown[]) => {
		const [status] = args
		if ((status === 429 || status === 503) && !res.hasHeader('Retry-After')) res.setHeader('Retry-After', DEFAULT_RETRY_AFTER_SECONDS)
		return writeHead(...args)
	}) as Response['writeHead']
	next()
}
