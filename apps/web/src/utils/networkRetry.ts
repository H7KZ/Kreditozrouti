import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { isAxiosError } from 'axios'

/** Searches sent as POST for their body. Repeating them changes nothing on the server. */
const READ_ONLY_POSTS = new Set(['/courses', '/study_plans', '/study_plans/courses', '/optimize'])

function isRead({ method, url }: InternalAxiosRequestConfig) {
	return method === 'get' || (method === 'post' && READ_ONLY_POSTS.has(url ?? ''))
}

/**
 * Sends a read once more when its connection breaks. Browsers do not do so for POST, and the next request usually gets
 * a fresh connection. Requests that store something are never repeated, because the first one may have arrived.
 */
export function withNetworkRetry(adapter: AxiosAdapter): AxiosAdapter {
	return async config => {
		try {
			return await adapter(config)
		} catch (error) {
			if (!isAxiosError(error) || error.code !== 'ERR_NETWORK' || !isRead(config)) throw error
			return adapter(config)
		}
	}
}
