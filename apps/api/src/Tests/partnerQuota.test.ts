import type { QuotaStore } from '@kreditozrouti/core/partner-api'
import { checkQuota } from '@kreditozrouti/core/partner-api'
import { expect, it } from 'vitest'

/** A counter lives a whole window from its first request on, which is longer than the window it counts. */
const store = (minute: number, day: number): QuotaStore => ({
	hit: (key, ttlSeconds) => Promise.resolve({ count: key.includes(':m:') ? minute : day, ttlSeconds }),
	peek: () => Promise.resolve(0)
})
const policy = { requestsPerMinute: 10, requestsPerDay: 100 }
const now = new Date('2026-12-26T18:00:50Z')

it('tells a customer over the limit when the counting starts again', async () => {
	expect(await checkQuota(store(11, 1), 1, policy, now)).toEqual({ allowed: false, window: 'minute', limit: 10, retryAfterSeconds: 10 })
	expect(await checkQuota(store(1, 101), 1, policy, now)).toEqual({ allowed: false, window: 'day', limit: 100, retryAfterSeconds: 6 * 3600 - 50 })
})

it('says the same in the answers before the limit', async () => {
	expect(await checkQuota(store(3, 3), 1, policy, now)).toMatchObject({ allowed: true, remaining: 7, resetSeconds: 10 })
	expect(await checkQuota(store(1, 99), 1, policy, now)).toMatchObject({ allowed: true, remaining: 1, resetSeconds: 6 * 3600 - 50 })
})

it('lets customers in while the counters cannot be reached', async () => {
	const away: QuotaStore = { hit: () => Promise.reject(new Error('no Redis')), peek: () => Promise.reject(new Error('no Redis')) }
	expect(await checkQuota(away, 1, policy, now)).toMatchObject({ allowed: true, degraded: true })
})
