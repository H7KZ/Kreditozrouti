import type { ConnectionOptions } from 'bullmq'
import { flushCompletedHours, recordUsage } from '@kreditozrouti/core/partner-api'
import { Queue, Worker } from 'bullmq'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mysql, queueRedis, redis } from '@api/clients'
import Config from '@api/Config/Config'
import { MysqlUsageSink, pruneUsage } from '@api/Services/Partner/MysqlUsageSink'
import { RedisUsageCounterStore } from '@api/Services/Partner/RedisUsageCounterStore'
import { migrate } from './support'

const at = (time: string) => new Date(`2026-12-26T${time}:00Z`)
const ROUTE = '/v1/courses/:id'
let consumerId = 0
let keyId = 0

const addKey = async (values: { allowed_origins?: string[]; revoked_at?: string; expires_at?: string } = {}, consumer = consumerId) => {
	const prefix = Math.random().toString(36).slice(2, 10)
	const { insertId } = await mysql
		.insertInto('api_keys')
		.values({
			consumer_id: consumer,
			prefix,
			key_hash: prefix.padEnd(64, '0'),
			scopes: JSON.stringify(['catalogue:read']),
			...values,
			allowed_origins: values.allowed_origins && JSON.stringify(values.allowed_origins)
		})
		.executeTakeFirstOrThrow()
	return Number(insertId)
}
const addConsumer = async (slug: string, disabled_at?: string) => {
	const plan = await mysql.selectFrom('api_plans').select('id').executeTakeFirst()
	const plan_id =
		plan?.id ??
		Number(
			(await mysql.insertInto('api_plans').values({ name: 'test', requests_per_minute: 10, requests_per_day: 100 }).executeTakeFirstOrThrow()).insertId
		)
	return Number((await mysql.insertInto('api_consumers').values({ slug, name: slug, plan_id, disabled_at }).executeTakeFirstOrThrow()).insertId)
}

beforeAll(async () => {
	await migrate()
	consumerId = await addConsumer('partner')
	keyId = await addKey()
})

describe('the usage of a partner', () => {
	const request = (time: string, durationMs: number) =>
		recordUsage(RedisUsageCounterStore, { consumerId, keyId, route: ROUTE, status: 200, durationMs }, at(time))
	const flush = (time: string) => flushCompletedHours(RedisUsageCounterStore, MysqlUsageSink, at(time))
	const stored = () => mysql.selectFrom('api_usage_hourly').select(['hour', 'request_count', 'total_duration_ms']).orderBy('hour').execute()

	beforeEach(async () => {
		await mysql.deleteFrom('api_usage_hourly').execute()
	})

	it('is counted for each hour, once, and leaves nothing of a finished hour in Redis', async () => {
		await request('10:10', 20)
		await request('10:50', 30)
		await request('11:10', 40)
		await flush('11:15')
		await flush('11:16')
		expect(await stored()).toEqual([{ hour: at('10:00'), request_count: 2, total_duration_ms: 50 }])
		expect(await redis.keys('usage:*2026-12-26T10*')).toEqual([])

		await flush('12:05')
		expect(await stored()).toHaveLength(2)
		expect(await redis.keys('usage:*')).toEqual([])
	})

	it('adds a request that was counted late to its hour', async () => {
		await request('10:10', 20)
		await flush('11:05')
		await request('10:59', 5)
		await flush('12:05')
		expect(await stored()).toEqual([{ hour: at('10:00'), request_count: 2, total_duration_ms: 25 }])
	})

	it('is kept for 13 months', async () => {
		const row = { consumerId, keyId, route: ROUTE, statusClass: 2, requestCount: 1, totalDurationMs: 1 }
		await MysqlUsageSink.addHourly(['2025-11-26 09:00:00', '2025-11-26 11:00:00'].map(hour => ({ ...row, hour })))
		expect(await pruneUsage(at('10:00'))).toBe(1)
		expect((await stored()).map(({ hour }) => hour)).toEqual([new Date('2025-11-26T11:00:00Z')])
	})
})

describe('the job that writes the usage', () => {
	const connection = queueRedis.options as ConnectionOptions
	const queue = new Queue('partner-usage-flush', { connection })
	const replicas: Worker[] = []
	afterAll(() => Promise.all([queue, ...replicas].map(each => each.close())))

	it('runs once at a time in all replicas together', async () => {
		vi.spyOn(Config, 'isEnvProduction').mockReturnValue(true)
		const { scraper } = await import('@api/bullmq')
		await scraper.schedulers()

		let running = 0
		let most = 0
		let finished = 0
		await queue.addBulk([1, 2, 3].map(id => ({ name: 'flush', data: { id } })))
		for (let i = 0; i < 2; i++) {
			replicas.push(
				new Worker(
					'partner-usage-flush',
					async () => {
						most = Math.max(most, ++running)
						await new Promise(resolve => setTimeout(resolve, 300))
						running--
						finished++
					},
					{ connection }
				)
			)
		}
		await vi.waitFor(() => expect(finished).toBe(3), { timeout: 20_000 })
		expect(most).toBe(1)
		await scraper.closeWorkers()
	})
})

describe('the sites that may call the partner API from a browser', () => {
	it('are the ones on a key that can be used now', async () => {
		const past = '2026-01-01 00:00:00'
		await addKey({ allowed_origins: ['https://a.example', 'https://b.example'] })
		await addKey({ allowed_origins: ['https://revoked.example'], revoked_at: past })
		await addKey({ allowed_origins: ['https://expired.example'], expires_at: past })
		await addKey({ allowed_origins: ['https://disabled.example'] }, await addConsumer('disabled', past))

		const { OriginRegistry } = await import('@api/Services/Partner/OriginRegistry')
		const known = async (origin: string) => ({ [origin]: await OriginRegistry.isKnown(origin) })
		const names = ['a', 'b', 'revoked', 'expired', 'disabled', 'other'].map(name => `https://${name}.example`)
		expect(Object.assign({}, ...(await Promise.all(names.map(known))))).toEqual(Object.fromEntries(names.map((name, i) => [name, i < 2])))
	})
})
