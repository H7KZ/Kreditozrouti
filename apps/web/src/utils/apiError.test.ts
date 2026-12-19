import { AxiosError, AxiosHeaders } from 'axios'
import { describe, expect, it } from 'vitest'
import { getApiErrorKind } from './apiError'

function failure(status: number) {
	const config = { headers: new AxiosHeaders() }
	return new AxiosError('failed', undefined, config, undefined, { status, statusText: '', data: {}, headers: {}, config })
}

describe('getApiErrorKind', () => {
	it.each([
		[429, 'rateLimited'],
		[404, 'notFound'],
		[403, 'invalid'],
		[500, 'server'],
		[503, 'server']
	] as const)('maps %i to %s', (status, kind) => {
		expect(getApiErrorKind(failure(status))).toBe(kind)
	})

	it('treats a request without an answer as a connection problem', () => {
		expect(getApiErrorKind(new AxiosError('timeout of 10000ms exceeded', 'ECONNABORTED'))).toBe('network')
	})
})
