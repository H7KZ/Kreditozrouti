/** Network/HTTP failure - retryable (up to 3 attempts with exponential backoff) */
export class InSISNetworkError extends Error {
	constructor(message: string) {
		super(message)
		this.name = 'InSISNetworkError'
	}
}

/** Parse failure - retryable (up to 3 attempts with exponential backoff) */
export class InSISParseError extends Error {
	constructor(message: string) {
		super(message)
		this.name = 'InSISParseError'
	}
}

/** No request may go out now: InSIS is left alone, or our own limiter has no slot. The job is delayed and keeps its attempts. */
export class InSISRateLimitError extends Error {
	constructor(public readonly retryAfterSeconds: number) {
		super(`No request to InSIS for ${retryAfterSeconds}s`)
		this.name = 'InSISRateLimitError'
	}
}
