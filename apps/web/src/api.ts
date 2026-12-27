import type { AxiosInstance } from 'axios'
import axios from 'axios'
import { i18n } from '@web/index.ts'
import { useAlertsStore } from '@web/stores'
import { getApiErrorKind } from '@web/utils/apiError'
import { withNetworkRetry } from '@web/utils/networkRetry'

const clientConfig = {
	baseURL: import.meta.env.VITE_API_URL ?? '/api',
	headers: {
		'Content-Type': 'application/json',
		Accept: 'application/json'
	},
	timeout: 10000,
	adapter: withNetworkRetry(axios.getAdapter(axios.defaults.adapter))
}

const api: AxiosInstance = axios.create(clientConfig)

/** For optional data: no global alert interceptor, so callers handle every failure themselves. */
export const quietApi: AxiosInstance = axios.create(clientConfig)

api.interceptors.response.use(
	response => response,
	(error: unknown) => {
		// Taken back by the page itself, because a newer question has replaced it.
		if (axios.isCancel(error)) return Promise.reject(error)
		const kind = getApiErrorKind(error)
		useAlertsStore().addAlert({
			type: 'error',
			title: i18n.global.t(`errors.${kind}.title`),
			description: i18n.global.t(`errors.${kind}.description`),
			timeout: 20_000
		})
		return Promise.reject(error)
	}
)

export default api
