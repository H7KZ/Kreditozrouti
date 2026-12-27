import type { AddressInfo } from 'node:net'
import cors from 'cors'
import express from 'express'
import { describe, expect, it } from 'vitest'
import { assertConfig, parseAllowedOrigins } from '../Config/Config'

describe('the list of allowed origins', () => {
	it('lets every listed site in, however the list is spaced', async () => {
		const server = express()
			.use(cors({ origin: parseAllowedOrigins(' https://a.example, https://b.example ,') }))
			.get('/', (_req, res) => void res.end())
			.listen(0)
		const allowed = async (origin: string) => {
			const { headers } = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { headers: { origin, connection: 'close' } })
			return headers.get('access-control-allow-origin')
		}
		expect(await allowed('https://a.example')).toBe('https://a.example')
		expect(await allowed('https://b.example')).toBe('https://b.example')
		expect(await allowed('https://c.example')).toBeNull()
		server.close()
	})

	it('is empty without a value', () => {
		expect(parseAllowedOrigins(undefined)).toEqual([])
		expect(parseAllowedOrigins('')).toEqual([])
	})
})

describe('the check at start', () => {
	const good = { port: 80, mysql: { uri: 'mysql://db/name' }, redis: { uri: 'redis://cache', password: undefined } }

	it('accepts a complete configuration', () => {
		expect(() => assertConfig(good)).not.toThrow()
	})

	it.each([NaN, 0, 80.5, 70_000])('refuses the port %f', port => {
		expect(() => assertConfig({ ...good, port })).toThrow('API_PORT')
	})

	it('names everything that is missing at once', () => {
		expect(() => assertConfig({ ...good, mysql: { uri: '' }, redis: { uri: '', password: undefined } })).toThrow(/MYSQL_URI.*REDIS_URI/)
	})
})
