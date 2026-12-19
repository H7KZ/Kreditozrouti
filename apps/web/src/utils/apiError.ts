import axios from 'axios'

export type ApiErrorKind = 'network' | 'rateLimited' | 'notFound' | 'invalid' | 'server'

/** What the visitor can do about a failed request, which is all an alert should tell them; see `errors` in the locales. */
export function getApiErrorKind(error: unknown): ApiErrorKind {
	if (!axios.isAxiosError(error)) return 'server'
	const status = error.response?.status
	if (status === undefined) return 'network'
	if (status === 429) return 'rateLimited'
	if (status === 404) return 'notFound'
	return status >= 500 ? 'server' : 'invalid'
}
