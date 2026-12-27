import Redis from 'ioredis'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'

/** Two replicas with clients of their own on one real Redis, because the limit is a script that Redis runs. */
const limit = { requestsPerSecond: 20, burst: 5, maxWaitMs: 5000 }
const clients: Redis[] = []

vi.mock('@scraper/Config/Config', () => ({ default: { insis: { rateLimit: limit }, build: {} } }))
vi.mock('@scraper/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
async function startReplica() {
	if (!process.env.TESTDB_PROJECT) throw new Error('This test empties a Redis. Run it with `pnpm test:db`.')
	const redis = new Redis(process.env.REDIS_URI!, { password: process.env.REDIS_PASSWORD, maxRetriesPerRequest: null })
	clients.push(redis)
	vi.resetModules()
	vi.doMock('@scraper/clients', () => ({ redis }))
	return (await import('../../Services/InSISRateLimitService')).acquireInSISRequestSlot
}
const replicas = [await startReplica(), await startReplica()]

beforeEach(async () => {
	limit.requestsPerSecond = 20
	limit.maxWaitMs = 5000
	await clients[0].flushall()
})
afterAll(() => clients.forEach(client => client.disconnect()))

it('lets out a burst and then the agreed number a second, all replicas together', async () => {
	const start = Date.now()
	const sentAt = await Promise.all(Array.from({ length: 45 }, (_, i) => replicas[i % 2]().then(() => Date.now() - start)))
	sentAt.sort((a, b) => a - b)

	expect(clients).toHaveLength(2)
	// 40 after the burst, at 20 a second. A timer may fire a little early.
	expect(sentAt.at(-1)).toBeGreaterThan(1900)
	for (const [i, at] of sentAt.entries()) expect(sentAt.filter(other => other >= at && other < at + 1000).length, `from ${i}`).toBeLessThanOrEqual(27)
})

it('refuses who would wait too long, without taking the place of anybody', async () => {
	// One every half a second, so that a slow machine does not let anybody else in meanwhile.
	limit.requestsPerSecond = 2
	limit.maxWaitMs = 1100
	const answers = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => replicas[i % 2]()))
	const granted = answers.filter(answer => answer.status === 'fulfilled').length
	expect(granted).toBeGreaterThanOrEqual(7)
	expect(granted).toBeLessThanOrEqual(9)

	// With the places of the refused ones taken, this would be a wait of ten seconds.
	limit.maxWaitMs = 1700
	await expect(replicas[0]()).resolves.toBeDefined()
})
