import { once } from 'node:events'
import net from 'node:net'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isRedisUnavailable } from '../clients/redisErrors'

const config = vi.hoisted(() => ({ redis: { uri: 'redis://127.0.0.1:1', password: undefined } }))
vi.mock('@api/Config/Config', () => ({ default: config }))
vi.mock('@api/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn() } }))

const { createRequestRedis } = await import('../clients/redis')

const servers: net.Server[] = []
afterEach(() => servers.splice(0).forEach(server => server.close()))

/** A Redis that takes connections and answers as `answer` says; undefined leaves the command waiting. */
async function startRedis(answer: (command: string) => string | undefined): Promise<string> {
	const server = net.createServer(socket => {
		socket.on('error', () => undefined)
		socket.on('data', data => {
			for (const command of data.toString().split(/(?=\*\d+\r\n)/)) {
				const reply = answer(command.toLowerCase())
				if (reply !== undefined) socket.write(reply)
			}
		})
	})
	servers.push(server)
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
	return `redis://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const isHandshake = (command: string) => /\r\n(?:hello|client|info)\r\n/.test(command)
const handshake = (command: string) =>
	command.includes('hello') ? '%1\r\n$6\r\nserver\r\n$5\r\nredis\r\n' : command.includes('info') ? '$9\r\nloading:0\r\n' : '+OK\r\n'

async function failureOf(uri: string, connected = true): Promise<{ error: unknown; ms: number }> {
	config.redis.uri = uri
	const client = createRequestRedis()
	if (connected) await once(client, 'ready')
	else await new Promise(resolve => setTimeout(resolve, 100))
	const start = Date.now()
	const error = await client.get('share:x').then(
		() => null,
		(reason: unknown) => reason
	)
	client.disconnect()
	return { error, ms: Date.now() - start }
}

describe('the Redis client of visitors', () => {
	it('gives up at once when nothing listens', async () => {
		const { error, ms } = await failureOf('redis://127.0.0.1:1', false)

		expect(isRedisUnavailable(error)).toBe(true)
		expect(ms).toBeLessThan(100)
	})

	it('gives up at once on a transaction, too', async () => {
		config.redis.uri = 'redis://127.0.0.1:1'
		const client = createRequestRedis()
		const error = await client
			.multi()
			.incr('usage:count')
			.expire('usage:count', 60)
			.exec()
			.catch((reason: unknown) => reason)
		client.disconnect()

		expect(isRedisUnavailable(error)).toBe(true)
	})

	it('gives up soon when Redis takes the command and stays silent', async () => {
		const { error, ms } = await failureOf(await startRedis(command => (isHandshake(command) ? handshake(command) : undefined)))

		expect(isRedisUnavailable(error)).toBe(true)
		expect(ms).toBeLessThan(1000)
	})

	it('reports a Redis that refuses writes as unavailable', async () => {
		const refuse = "-OOM command not allowed when used memory > 'maxmemory'.\r\n"
		const { error } = await failureOf(await startRedis(command => (isHandshake(command) ? handshake(command) : refuse)))

		expect(isRedisUnavailable(error)).toBe(true)
	})

	it('does not hide a programming error as an outage', async () => {
		const { error } = await failureOf(
			await startRedis(command => (isHandshake(command) ? handshake(command) : '-WRONGTYPE Operation against a key holding the wrong kind of value\r\n'))
		)

		expect(error).toBeInstanceOf(Error)
		expect(isRedisUnavailable(error)).toBe(false)
		expect(isRedisUnavailable(new Error('boom'))).toBe(false)
	})
})
