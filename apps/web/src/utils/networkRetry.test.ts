import type { AxiosAdapter } from 'axios'
import axios, { AxiosError } from 'axios'
import { describe, expect, it, vi } from 'vitest'
import { withNetworkRetry } from './networkRetry'

/** A client whose first requests fail with the given codes before one succeeds. */
function clientFailingWith(...codes: string[]) {
	const adapter = vi.fn<AxiosAdapter>(config => {
		const code = codes.shift()
		if (code) return Promise.reject(new AxiosError('failed', code, config))
		return Promise.resolve({
			data: JSON.parse((config.data as string | undefined) ?? 'null') as unknown,
			status: 200,
			statusText: 'OK',
			headers: {},
			config
		})
	})
	return { client: axios.create({ adapter: withNetworkRetry(adapter, 0) }), adapter }
}

describe('withNetworkRetry', () => {
	it('repeats a search with the same filters when the connection breaks', async () => {
		const { client, adapter } = clientFailingWith('ERR_NETWORK', 'ERR_NETWORK', 'ERR_NETWORK')
		await expect(client.post('/courses', { campuses: ['jizni-mesto'] })).resolves.toMatchObject({ data: { campuses: ['jizni-mesto'] } })
		expect(adapter).toHaveBeenCalledTimes(4)
	})

	it('reports the failure when the connection keeps breaking', async () => {
		const { client, adapter } = clientFailingWith(...Array<string>(9).fill('ERR_NETWORK'))
		await expect(client.get('/share/abc')).rejects.toMatchObject({ code: 'ERR_NETWORK' })
		expect(adapter).toHaveBeenCalledTimes(4)
	})

	it.each(['/share', '/ical', '/bug-report'])('never repeats %s, which stores or sends something', async url => {
		const { client, adapter } = clientFailingWith('ERR_NETWORK')
		await expect(client.post(url, {})).rejects.toMatchObject({ code: 'ERR_NETWORK' })
		expect(adapter).toHaveBeenCalledTimes(1)
	})

	it('does not repeat a request that timed out or was refused', async () => {
		for (const code of ['ECONNABORTED', 'ERR_BAD_RESPONSE']) {
			const { client, adapter } = clientFailingWith(code)
			await expect(client.get('/courses/4IT101/studolog')).rejects.toMatchObject({ code })
			expect(adapter).toHaveBeenCalledTimes(1)
		}
	})
})
