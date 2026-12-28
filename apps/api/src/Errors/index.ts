import { ZodIssue } from 'zod'

interface ApiErrorOptions {
	/** Extra code some clients match on. */
	code?: string
	/** For 429 and 503: when asking again makes sense. Sent as `Retry-After`. */
	retryAfterSeconds?: number
}

export class ApiError extends Error {
	public readonly code?: string
	public readonly retryAfterSeconds?: number

	constructor(
		public readonly status: number,
		public readonly type: string,
		message: string,
		public readonly details?: Record<string, unknown>,
		{ code, retryAfterSeconds }: ApiErrorOptions = {}
	) {
		super(message)
		this.name = 'ApiError'
		this.code = code
		this.retryAfterSeconds = retryAfterSeconds
	}
}

/** Enough to correct a request. */
const MAX_ISSUES = 20

export const Errors = {
	unauthorized: (msg = 'Unauthorized') => new ApiError(401, 'UNAUTHORIZED', msg),

	validation: (issues: ZodIssue[], msg = 'Validation failed') => new ApiError(403, 'VALIDATION', msg, { issues: issues.slice(0, MAX_ISSUES) }),

	forbidden: (msg = 'Forbidden') => new ApiError(403, 'FORBIDDEN', msg),

	/** 422, used by the partner API. Internal routes keep `validation` (403) for compatibility with the web app. */
	unprocessable: (issues: ZodIssue[], msg = 'Validation failed') => new ApiError(422, 'VALIDATION', msg, { issues: issues.slice(0, MAX_ISSUES) }),

	rateLimited: (msg = 'Too many requests', details?: Record<string, unknown>, options?: ApiErrorOptions) =>
		new ApiError(429, 'RATE_LIMITED', msg, details, options),

	/** Something the request needs is away or overloaded. Not the visitor's fault and worth another try. */
	unavailable: (msg = 'The server cannot answer this right now. Please try again in a moment.', options?: ApiErrorOptions) =>
		new ApiError(503, 'UNAVAILABLE', msg, undefined, options),

	notFound: (msg = 'Not found') => new ApiError(404, 'NOT_FOUND', msg),

	internal: (msg = 'Internal server error') => new ApiError(500, 'INTERNAL', msg)
}
