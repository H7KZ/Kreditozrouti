import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { CanceledError, isAxiosError } from 'axios'

/** Searches sent as POST for their body. Repeating them changes nothing on the server. */
const READ_ONLY_POSTS = new Set(['/courses', '/study_plans', '/study_plans/courses', '/optimize'])

/** Requests sent together share a connection and break together, so one more try is not enough for all of them. */
const MAX_REPEATS = 3

function isRead({ method, url }: InternalAxiosRequestConfig) {
	return method === 'get' || (method === 'post' && READ_ONLY_POSTS.has(url ?? ''))
}

/**
 * Repeats a read when its connection breaks. Browsers do not do so for POST, and the next request usually gets a fresh
 * connection. Requests that store something are never repeated, because the first one may have arrived, and neither
 * is one that its `signal` has taken back.
 */
export function withNetworkRetry(adapter: AxiosAdapter, delayMs = 200): AxiosAdapter {
	return async config => {
		for (let repeats = 0; ; repeats++) {
			if (config.signal?.aborted) throw new CanceledError(undefined, config)
			try {
				return await adapter(config)
			} catch (error) {
				if (repeats === MAX_REPEATS || !isAxiosError(error) || error.code !== 'ERR_NETWORK' || !isRead(config)) throw error
				// The random part spreads requests that broke together.
				await new Promise(resolve => setTimeout(resolve, delayMs * (repeats + Math.random())))
			}
		}
	}
}
