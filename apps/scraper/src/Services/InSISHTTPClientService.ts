import { InSISRequestTries } from '@kreditozrouti/core/queue'
import Axios, { AxiosError, AxiosInstance, AxiosRequestConfig } from 'axios'
import axiosRetry from 'axios-retry'
import Config from '@scraper/Config/Config'
import LoggerJobContext from '@scraper/Context/LoggerJobContext'
import { InSISNetworkError, InSISParseError, InSISRateLimitError } from '@scraper/Errors/InSISErrors'
import { recordInSISResponse } from '@scraper/metrics'
import { InSISBreakerService } from '@scraper/Services/InSISBreakerService'
import { acquireInSISRequestSlot } from '@scraper/Services/InSISRateLimitService'
import { hasTitle } from '@scraper/Utils/HTMLUtils'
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
}

export interface HttpError {
	success: false
	error: Error | AxiosError
	status?: number
	statusText?: string
	/** Set when no request may go out now: seconds until InSIS may be asked again. The job is delayed, not failed. */
	retryAfter?: number
}

/**
 * Takes what is needed from a page and throws when it is not the page we asked for. InSIS answers 200 also with a login
 * or maintenance page, so only the reader can tell, and the breaker learns from it whether InSIS works for us.
 */
export type PageReader<T> = (html: string) => T

/** Title of the catalog search form and of its results. */
export const CATALOG_TITLE = 'Katalog předmětů'

/** Several times the largest page we read. */
const MAX_RESPONSE_BYTES = 20 * 1024 * 1024

/** URLs come from scraped links and operator commands; nothing but InSIS may be asked. */
export function assertInSISUrl(url: string): void {
	if (!URL.canParse(url) || new URL(url).origin !== Config.insis.baseDomain) throw new Error(`Refusing to request a URL outside InSIS: ${url}`)
}

/** Set when InSIS asks to be left alone. A 503 without the header is an ordinary outage. */
function requestedBreak(error: AxiosError): { seconds: number | undefined } | undefined {
	const status = error.response?.status
	const header = error.response?.headers['retry-after'] as string | undefined
	if (status !== 429 && !(status === 503 && header)) return undefined
	if (!header) return { seconds: undefined }

	const seconds = /^\d+$/.test(header) ? Number(header) : (new Date(header).getTime() - Date.now()) / 1000
	return { seconds: Number.isNaN(seconds) ? undefined : seconds }
}

function mayRepeat(error: AxiosError): boolean {
	// Our time limit, and a body over the size limit: asking again would cost InSIS the same once more.
	const gaveUp = !error.response && (error.code === AxiosError.ERR_CANCELED || error.code === AxiosError.ERR_BAD_RESPONSE)
	return !gaveUp && !requestedBreak(error)
}

/** Without repeats and interceptors, so whoever uses it directly must hold a slot. */
function createBareClient(): AxiosInstance {
	return Axios.create({
		maxContentLength: MAX_RESPONSE_BYTES,
		// Every request spends a token, and a redirect followed inside the HTTP library would not. The pages we read
		// answer directly, so a redirect means a login page or a moved path, and is a failure that shows.
		maxRedirects: 0
	})
}

/** Covers the whole answer; axios' own timeout ends with the headers. */
const timeLimit = () => AbortSignal.timeout(Config.insis.requestTimeoutMs)

function responseStatus(error: AxiosError): string {
	if (error.response) return String(error.response.status)
	return error.code === AxiosError.ERR_CANCELED ? 'timeout' : 'network_error'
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
		this.client = createBareClient()
		axiosRetry(this.client, {
			retries: InSISRequestTries.httpTries - 1,
			retryDelay: (retryCount, error) => axiosRetry.exponentialDelay(retryCount, error, 500),
			retryCondition: error => mayRepeat(error) && axiosRetry.isNetworkOrIdempotentRequestError(error)
		})

		// The single choke point for the global InSIS rate limit. It sits in a request
		// interceptor rather than in get()/post() so that axios-retry's re-issued attempts pass
		// through it too - a retry is another request at InSIS and has to spend a token like any
		// other. Every outbound InSIS call in the scraper goes through this class, so this is the
		// one place the ceiling has to hold.
		this.client.interceptors.request.use(async config => {
			assertInSISUrl(config.url ?? '')
			while (await acquireInSISRequestSlot()) {
				const retryAfter = await this.testInSIS()
				if (retryAfter !== null) throw new InSISRateLimitError(retryAfter)
			}
			// Starts only now, because waiting for a slot is not InSIS being slow.
			config.signal = timeLimit()

			return config
		})
	}

	/**
	 * Performs a GET request with automatic error handling.
	 */
	get<T>(url: string, read: PageReader<T>): Promise<HttpResponse<T>> {
		return this.request({ method: 'GET', url }, read)
	}

	/**
	 * Performs a POST request with automatic error handling.
	 */
	post<T>(url: string, data: string, read: PageReader<T>): Promise<HttpResponse<T>> {
		return this.request({ method: 'POST', url, data }, read)
	}

	/**
	 * Performs a GET request, returning null on failure (for use in batch operations). Throws while InSIS wants no
	 * requests, because every page of the batch would then be skipped.
	 */
	async getSilent<T>(url: string, read: PageReader<T>): Promise<T | null> {
		const result = await this.get(url, read)
		if (!result.success && result.retryAfter !== undefined) throw new InSISRateLimitError(result.retryAfter)
		return result.success ? result.data : null
	}

	/**
	 * Asks for the catalog, a page that is always there, and tells the breaker whether InSIS works for us. The page the job
	 * wants could be broken by itself. The caller holds the slot for it. Returns null, or the seconds until the next try.
	 */
	private async testInSIS(): Promise<number | null> {
		let works = false
		let refused = false
		let asked: ReturnType<typeof requestedBreak>
		try {
			const response = await createBareClient().get<unknown>(Config.insis.catalogExtendedSearchUrl, { headers: this.headers, signal: timeLimit() })
			recordInSISResponse(String(response.status))
			works = hasTitle(String(response.data), CATALOG_TITLE)
		} catch (error) {
			if (!Axios.isAxiosError(error)) throw error
			recordInSISResponse(responseStatus(error))
			asked = requestedBreak(error)
			refused = error.response?.status === 403
		}

		if (asked) return InSISBreakerService.limited(asked.seconds)
		if (!works) return InSISBreakerService.testFailed(refused ? 'refused' : 'unusable')
		await InSISBreakerService.testPassed()
		return null
	}

	/** Several pages failed. The page of this job stays failed whatever comes out, so nothing is thrown. */
	private async confirmTrouble(): Promise<void> {
		try {
			await acquireInSISRequestSlot()
		} catch {
			// Another replica began a pause meanwhile, which ends with a test of its own.
			return
		}
		await this.testInSIS()
	}

	private async request<T>(config: AxiosRequestConfig & { url: string }, read: PageReader<T>): Promise<HttpResponse<T>> {
		const page = `${config.method} ${config.url} ${String(config.data ?? '')}`
		let html: string
		try {
			const response = await this.client.request<unknown>({ ...config, headers: this.headers })
			recordInSISResponse(String(response.status))
			html = String(response.data)
		} catch (error) {
			return this.handleError(error, config.url, page)
		}

		let data: T
		try {
			data = read(html)
		} catch (error) {
			const { message } = error as Error
			LoggerJobContext.add({ [`${this.logPrefix}_error`]: message, [`${this.logPrefix}_url`]: config.url })
			if (await InSISBreakerService.unusable(page)) await this.confirmTrouble()
			return { success: false, status: 200, error: error instanceof InSISParseError ? error : new InSISParseError(`Extraction error: ${message}`) }
		}
		await InSISBreakerService.usable()
		return { success: true, data }
	}

	private async handleError(error: unknown, url: string, page: string): Promise<HttpError> {
		if (error instanceof InSISRateLimitError) {
			LoggerJobContext.add({ [`${this.logPrefix}_paused`]: error.retryAfterSeconds })
			return { success: false, error, retryAfter: error.retryAfterSeconds }
		}

		if (Axios.isAxiosError(error)) {
			const status = error.response?.status
			recordInSISResponse(responseStatus(error))
			LoggerJobContext.add({
				[`${this.logPrefix}_error`]: error.message,
				[`${this.logPrefix}_status`]: status,
				[`${this.logPrefix}_status_text`]: error.response?.statusText,
				[`${this.logPrefix}_url`]: url,
				...(error.response?.headers.location ? { [`${this.logPrefix}_redirect`]: String(error.response.headers.location) } : {})
			})

			const failure = { success: false, error, status, statusText: error.response?.statusText } as const
			const asked = requestedBreak(error)
			if (asked) return { ...failure, retryAfter: await InSISBreakerService.limited(asked.seconds) }

			if (await (status === 403 ? InSISBreakerService.refused(page) : InSISBreakerService.unusable(page))) await this.confirmTrouble()
			return failure
		}

		const err = error as Error
		LoggerJobContext.add({
			[`${this.logPrefix}_error`]: err.message,
			[`${this.logPrefix}_url`]: url
		})
		return { success: false, error: err }
	}
}

/** The error a job ends with after a failed request: a delay, a page we cannot use, or a failure of InSIS or the network. */
export function requestError(result: HttpError, page: string): Error {
	if (result.retryAfter !== undefined) return new InSISRateLimitError(result.retryAfter)
	if (result.error instanceof InSISParseError) return result.error
	return new InSISNetworkError(`${page} could not be fetched (HTTP ${result.status ?? 'none'})`)
}

/**
 * Creates a pre-configured HTTP client for InSIS requests.
 */
export function createInSISClient(logPrefix?: string): InSISHTTPClientService {
	return new InSISHTTPClientService({ logPrefix })
}
