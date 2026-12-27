import { isRedisUnavailable } from '@api/clients/redisErrors'
import { ApiError, Errors } from '@api/Errors'

/** Codes of mysql2 and of Node's sockets that say the database is away or full, not that the query was wrong. */
const MYSQL_UNAVAILABLE = new Set([
	'EAI_AGAIN',
	'ECONNREFUSED',
	'ECONNRESET',
	'EHOSTUNREACH',
	'ENOTFOUND',
	'EPIPE',
	'ER_CON_COUNT_ERROR',
	'ER_LOCK_WAIT_TIMEOUT',
	'ER_QUERY_TIMEOUT',
	'ER_SERVER_SHUTDOWN',
	'ETIMEDOUT',
	'POOL_ENQUEUELIMIT',
	'PROTOCOL_CONNECTION_LOST',
	'PROTOCOL_SEQUENCE_TIMEOUT'
])

/** Answers for what the body parser and the router refuse. Their own messages repeat parts of the request. */
const CLIENT_ERRORS: Record<number, [type: string, message: string]> = {
	400: ['BAD_REQUEST', 'The request could not be read.'],
	413: ['PAYLOAD_TOO_LARGE', 'The request body is too large.'],
	415: ['UNSUPPORTED_MEDIA_TYPE', 'The encoding of the request body is not supported.']
}

/** `http-errors` marks a message as safe for the client with `expose`; an upstream's status, such as axios carries, has no such mark. */
function clientErrorStatus(err: Error & { status?: unknown; expose?: unknown }): number | null {
	if (err instanceof URIError) return 400
	return err.expose === true && typeof err.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : null
}

/**
 * What the caller may learn about an error: a mistake in the request or an outage has an answer of its own, everything else is
 * our bug and gets a fixed text. Log the original for every answer from 500 up.
 */
export function toPublicError(err: unknown): ApiError {
	if (err instanceof ApiError) return err.type === 'INTERNAL' ? Errors.internal() : err
	if (!(err instanceof Error)) return Errors.internal()

	const status = clientErrorStatus(err)
	if (status !== null) {
		const [type, message] = CLIENT_ERRORS[status] ?? CLIENT_ERRORS[400]
		return new ApiError(status, type, message)
	}

	const { code } = err as { code?: unknown }
	if (isRedisUnavailable(err) || (typeof code === 'string' && MYSQL_UNAVAILABLE.has(code))) return Errors.unavailable()
	return Errors.internal()
}
