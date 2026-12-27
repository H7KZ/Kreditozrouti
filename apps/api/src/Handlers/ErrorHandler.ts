import { NextFunction, Request, Response } from 'express'
import { ApiError } from '@api/Errors'
import { toPublicError } from '@api/Errors/toPublicError'
import { logger } from '@api/logger'

/** The error behind an answer from 500 up, in the one log line of the request. */
export function recordCause(err: unknown, answer: ApiError, res: Response): void {
	if (answer.status < 500 || err === answer) return
	if (res.locals.wideEvent) res.locals.wideEvent.err = err
	else logger.error({ err }, 'express.unhandled_error')
}

/** Answers errors of the site's own routes; the partner API has `ProblemHandler`. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function ErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
	const answer = toPublicError(err)
	recordCause(err, answer, res)

	// The answer already started, so it can only be cut off for the client to notice.
	if (res.headersSent) {
		res.destroy()
		return
	}

	if (answer.retryAfterSeconds !== undefined) res.setHeader('Retry-After', answer.retryAfterSeconds)
	res.status(answer.status).json({
		type: answer.type,
		...(answer.code ? { code: answer.code } : {}),
		message: answer.message,
		details: answer.details ?? {}
	})
}

export default ErrorHandler
