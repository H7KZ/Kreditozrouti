import http from 'node:http'
import type { AddressInfo } from 'node:net'
import compression from 'compression'
import express from 'express'
import { expect, it } from 'vitest'
import { initSSE, sendSSEEvent } from '../Utils/Sse'

it('hands every event over at once to a browser that accepts compression', async () => {
	const app = express()
	app.use(compression({}))
	app.get('/', (_req, res) => {
		initSSE(res)
		sendSSEEvent(res, 'progress', { status: 'waiting' })
	})
	const server = app.listen(0)

	const first = await new Promise<string>((resolve, reject) => {
		const { port } = server.address() as AddressInfo
		const req = http.get({ port, headers: { 'accept-encoding': 'gzip, br' } }, res => res.once('data', (chunk: Buffer) => resolve(chunk.toString())))
		setTimeout(() => reject(new Error('no event arrived')), 1000).unref()
		req.on('error', reject)
	}).finally(() => {
		server.closeAllConnections()
		server.close()
	})

	expect(first).toBe('event: progress\ndata: {"status":"waiting"}\n\n')
})
