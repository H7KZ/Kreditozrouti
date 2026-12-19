import Axios, { AxiosError, AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios'
import axiosRetry from 'axios-retry'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISRateLimitError } from '@scraper/Errors/InSISErrors'
import { recordInSISResponse } from '@scraper/metrics'
import { acquireInSISRequestSlot, pauseInSISRequests } from '@scraper/Services/InSISRateLimitService'
import { createRequestHeaders } from '@scraper/Utils/HTTPUtils'

export interface HttpClientOptions {
	/** Context key prefix for logging */
	logPrefix?: string
	/** Custom headers to merge with defaults */
	headers?: Record<string, string>
}

export interface HttpResult<T> {
	success: true
	data: T
	response: AxiosResponse<T>
}

export interface HttpError {
	success: false
	error: Error | AxiosError
	status?: number
	statusText?: string
	/** Set when InSIS asked for a break: seconds until it may be asked again. The job is delayed, not failed. */
	retryAfter?: number
}

/** The worker runs one job at a time, so a connection InSIS never answers would stop it for good. */
const REQUEST_TIMEOUT_MS = 30_000

/** Several times the largest page we read. */
const MAX_RESPONSE_BYTES = 20 * 1024 * 1024

const DEFAULT_PAUSE_SECONDS = 60
const MAX_PAUSE_SECONDS = 3600

/** URLs come from scraped links and operator commands; nothing but InSIS may be asked. */
export function assertInSISUrl(url: string): void {
	if (!URL.canParse(url) || new URL(url).origin !== Config.insis.baseDomain) throw new Error(`Refusing to request a URL outside InSIS: ${url}`)
}

/** Seconds InSIS wants to be left alone, or undefined when the failure is an ordinary one. */
function requestedPause(error: AxiosError): number | undefined {
	const status = error.response?.status
	const header = error.response?.headers['retry-after'] as string | undefined
	// A 503 without the header is an ordinary outage, retried like any other server error.
	if (status !== 429 && !(status === 503 && header)) return undefined

	const seconds = header === undefined ? NaN : /^\d+$/.test(header) ? Number(header) : (new Date(header).getTime() - Date.now()) / 1000
	return Number.isNaN(seconds) ? DEFAULT_PAUSE_SECONDS : Math.min(Math.max(1, Math.ceil(seconds)), MAX_PAUSE_SECONDS)
}

export type HttpResponse<T> = HttpResult<T> | HttpError

/**
 * HTTP client wrapper for InSIS requests.
 * Provides consistent error handling, logging, and header management.
 */
export default class InSISHTTPClientService {
	private readonly client: AxiosInstance
	private readonly headers: Record<string, string>
	private readonly logPrefix: string

	constructor(options: HttpClientOptions = {}) {
		this.headers = { ...createRequestHeaders(), ...options.headers }
		this.logPrefix = options.logPrefix ?? 'http'
		this.client = Axios.create({
			timeout: REQUEST_TIMEOUT_MS,
			maxContentLength: MAX_RESPONSE_BYTES,
			beforeRedirect: (options: Record<string, unknown>) => assertInSISUrl(String(options.href))
		})
		axiosRetry(this.client, {
			retries: 3,
			shouldResetTimeout: true,
			retryDelay: (retryCount, error) => axiosRetry.exponentialDelay(retryCount, error),
			retryCondition: error => requestedPause(error) === undefined && axiosRetry.isNetworkOrIdempotentRequestError(error)
		})

		// The single choke point for the global InSIS rate limit. It sits in a request
		// interceptor rather than in get()/post() so that axios-retry's re-issued attempts pass
		// through it too - a retry is another request at InSIS and has to spend a token like any
		// other. Every outbound InSIS call in the scraper goes through this class, so this is the
		// one place the ceiling has to hold.
		this.client.interceptors.request.use(async config => {
			assertInSISUrl(config.url ?? '')
			await acquireInSISRequestSlot()

			return config
		})
	}

	/**
	 * Performs a GET request with automatic error handling.
	 */
	async get<T = string>(url: string, config?: AxiosRequestConfig): Promise<HttpResponse<T>> {
		try {
			const response = await this.client.get<T>(url, {
				...config,
				headers: { ...this.headers, ...config?.headers }
			})
			recordInSISResponse(String(response.status))
			return { success: true, data: response.data, response }
		} catch (error) {
			return this.handleError(error, url)
		}
	}

	/**
	 * Performs a POST request with automatic error handling.
	 */
	async post<T = string>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<HttpResponse<T>> {
		try {
			const response = await this.client.post<T>(url, data, {
				...config,
				headers: { ...this.headers, ...config?.headers }
			})
			recordInSISResponse(String(response.status))
			return { success: true, data: response.data, response }
		} catch (error) {
			return this.handleError(error, url)
		}
	}

	/**
	 * Performs a GET request, returning null on failure (for use in batch operations). Throws while InSIS wants no
	 * requests, because every page of the batch would then be skipped.
	 */
	async getSilent<T = string>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T> | null> {
		const result = await this.get<T>(url, config)
		if (!result.success && result.retryAfter !== undefined) throw new InSISRateLimitError(result.retryAfter)
		return result.success ? result.response : null
	}

	private async handleError(error: unknown, url: string): Promise<HttpError> {
		if (error instanceof InSISRateLimitError) {
			LoggerJobContext.add({ [`${this.logPrefix}_paused`]: error.retryAfterSeconds })
			return { success: false, error, retryAfter: error.retryAfterSeconds }
		}

		if (Axios.isAxiosError(error)) {
			recordInSISResponse(error.response ? String(error.response.status) : error.code === 'ECONNABORTED' ? 'timeout' : 'network_error')
			LoggerJobContext.add({
				[`${this.logPrefix}_error`]: error.message,
				[`${this.logPrefix}_status`]: error.response?.status,
				[`${this.logPrefix}_status_text`]: error.response?.statusText,
				[`${this.logPrefix}_url`]: url
			})

			const retryAfter = requestedPause(error)
			if (retryAfter !== undefined) await pauseInSISRequests(retryAfter)

			return {
				success: false,
				error,
				status: error.response?.status,
				statusText: error.response?.statusText,
				...(retryAfter !== undefined ? { retryAfter } : {})
			}
		}

		const err = error as Error
		LoggerJobContext.add({
			[`${this.logPrefix}_error`]: err.message,
			[`${this.logPrefix}_url`]: url
		})
		return { success: false, error: err }
	}
}

/**
 * Creates a pre-configured HTTP client for InSIS requests.
 */
export function createInSISClient(logPrefix?: string): InSISHTTPClientService {
	return new InSISHTTPClientService({ logPrefix })
}
