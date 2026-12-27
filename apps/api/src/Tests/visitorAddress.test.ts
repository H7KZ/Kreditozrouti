import express from 'express'
import { describe, expect, it } from 'vitest'
import { trustedProxyHops } from '../Config/Config'
import { coarseNetwork, visitorKey } from '../Utils/visitorAddress'

describe('visitorKey', () => {
	it('counts an IPv4 visitor by address, also over an IPv6 socket', () => {
		expect(visitorKey('203.0.113.7')).toBe('203.0.113.7')
		expect(visitorKey('::ffff:203.0.113.7')).toBe('203.0.113.7')
	})

	it('counts every address of one /64 as the same visitor', () => {
		const key = visitorKey('2001:db8:1:2::1')

		expect(key).toBe('2001:db8:1:2::/64')
		expect(visitorKey('2001:0DB8:0001:0002:ffff:ffff:ffff:ffff')).toBe(key)
		expect(visitorKey('2001:db8:1:3::1')).not.toBe(key)
		expect(visitorKey('2001:db8::1')).toBe('2001:db8:0:0::/64')
	})
})

it('coarseNetwork keeps only the network', () => {
	expect(coarseNetwork('203.0.113.7')).toBe('203.0.113.0/24')
	expect(coarseNetwork('::ffff:203.0.113.7')).toBe('203.0.113.0/24')
	expect(coarseNetwork('2001:db8:1:2::1')).toBe('2001:db8:1::/48')
	expect(coarseNetwork(undefined)).toBeUndefined()
})

describe('trusted proxies', () => {
	/** The address Express counts for a request that arrives from the nearest proxy with this `X-Forwarded-For`. */
	function countedAddress(hops: number, forwardedFor: string): string | undefined {
		const app = express()
		app.set('trust proxy', hops)
		const req = Object.create(app.request) as express.Request
		return Object.assign(req, { app, headers: { 'x-forwarded-for': forwardedFor }, socket: { remoteAddress: '172.18.0.2' }, connection: {} }).ip
	}

	it('finds the visitor behind Cloudflare and Traefik, whatever the visitor claims', () => {
		expect(countedAddress(2, '203.0.113.7, 172.64.0.1')).toBe('203.0.113.7')
		expect(countedAddress(2, '198.51.100.1, 10.0.0.1, 203.0.113.7, 172.64.0.1')).toBe('203.0.113.7')
	})

	it('finds a visitor who reached Traefik directly', () => {
		expect(countedAddress(2, '203.0.113.7')).toBe('203.0.113.7')
	})

	it('are none on a developer computer, one by default, and what is set otherwise', () => {
		expect(trustedProxyHops(undefined, true)).toBe(0)
		expect(trustedProxyHops('', false)).toBe(1)
		expect(trustedProxyHops('2', false)).toBe(2)
	})

	it('are never guessed from a broken value', () => {
		for (const value of ['true', '-1', '1.5', '2 hops', '99']) expect(() => trustedProxyHops(value, false)).toThrow('API_TRUSTED_PROXY_HOPS')
	})
})
