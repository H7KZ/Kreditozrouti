/** Replies of a Redis that is up but cannot serve: full, still loading, read-only or unable to write to disk. */
const UNABLE_TO_SERVE = /^(?:OOM|LOADING|READONLY|MISCONF|MASTERDOWN|BUSY)\b/
/** ioredis reports these as plain errors without a code. */
const NOT_CONNECTED =
	/^(?:Command timed out|Connection is closed\.|Stream isn't writeable|Socket timeout\.|Redis connection is not ready|Reached the max retries per request limit)/

/** Whether a failed Redis command says that Redis is away, slow or full, rather than that the command was wrong. */
export function isRedisUnavailable(error: unknown): boolean {
	return error instanceof Error && (NOT_CONNECTED.test(error.message) || UNABLE_TO_SERVE.test(error.message))
}
