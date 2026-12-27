import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Sorted sets and keys with an expiry, in memory and on the clock of `Date`. */
const redis = vi.hoisted(() => {
	const sets = new Map<string, Map<string, number>>()
	const keys = new Map<string, number>()
	const ttl = (key: string) => Math.max(-2, (keys.get(key) ?? 0) - Date.now())
	const set = (key: string) => sets.get(key) ?? sets.set(key, new Map()).get(key)!
	return {
		clear: () => [sets, keys].forEach(map => map.clear()),
		pttl: (key: string) => Promise.resolve(ttl(key)),
		set: (key: string, _value: string, _px: string, ms: number) => Promise.resolve(void keys.set(key, Date.now() + ms)),
		zrem: (key: string, member: string) => Promise.resolve(Number(set(key).delete(member))),
		multi() {
			const results: [null, number][] = []
			const chain = {
				zremrangebyscore: (key: string, _min: number, max: number) => {
					for (const [member, score] of set(key)) if (score <= max) set(key).delete(member)
					return chain.push(0)
				},
				zadd: (key: string, score: number, member: string) => chain.push(set(key).set(member, score).size),
				zcard: (key: string) => chain.push(set(key).size),
				pexpire: () => chain.push(1),
				push: (result: number) => (results.push([null, result]), chain),
				exec: () => Promise.resolve(results)
			}
			return chain
		}
	}
})

const stored = vi.hoisted(() => new Map<string, unknown>())
const findDue = vi.hoisted(() => vi.fn<() => Promise<string[]>>())
const markFailed = vi.hoisted(() => vi.fn<(ident: string) => Promise<void>>(() => Promise.resolve()))
const deleteExpired = vi.hoisted(() => vi.fn<() => Promise<void>>())
const config = vi.hoisted(() => ({ studolog: { apiKey: 'test-key' }, build: { version: 'test', commit: 'test' } }))

vi.mock('@api/clients', () => ({ redis }))
vi.mock('@api/Services/StudologRatingStore', () => ({
	StudologRatingStore: {
		find: (idents: string[]) => Promise.resolve(new Map(idents.filter(ident => stored.has(ident)).map(ident => [ident, stored.get(ident)]))),
		isCourse: (ident: string) => Promise.resolve(!ident.startsWith('NOPE')),
		save: (ident: string, stats: unknown) => Promise.resolve(void stored.set(ident, stats)),
		deleteExpired,
		markFailed,
		findDue
	}
}))
vi.mock('@api/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn() } }))
vi.mock('@api/Config/Config', () => ({ default: config }))
const { default: StudologService } = await import('../Services/StudologService')
const { default: RefreshStudologRatingsJob } = await import('../Jobs/RefreshStudologRatingsJob')

const upstream = vi.fn<typeof fetch>()
vi.stubGlobal('fetch', upstream)

const answer = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init)

describe('StudologService', () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] })
		upstream.mockReset()
		stored.clear()
		redis.clear()
	})
	afterEach(() => vi.useRealTimers())

	it('returns the rating, and null for an unknown, unrated or rotating subject', async () => {
		upstream.mockResolvedValueOnce(answer({ name: 'Programování', score: 4.2, difficulty: 'lehké' }))
		expect(await StudologService.getStats('4IT101')).toEqual({ score: 4.2, difficulty: 'lehké' })

		upstream.mockResolvedValueOnce(answer({}, { status: 404 }))
		expect(await StudologService.getStats('XXX')).toBeNull()

		upstream.mockResolvedValueOnce(answer({ score: null, difficulty: null }))
		expect(await StudologService.getStats('4IT102')).toBeNull()

		upstream.mockResolvedValueOnce(answer({ name: 'International Week - Topic', score: 5, difficulty: null }))
		expect(await StudologService.getStats('IW1')).toBeNull()
	})

	it('asks once per course and keeps the answer, also when there is no rating', async () => {
		upstream.mockResolvedValueOnce(answer({ score: 4.2, difficulty: 'lehké' })).mockResolvedValueOnce(answer({}, { status: 404 }))

		for (let i = 0; i < 2; i++) {
			expect(await StudologService.getStats('4IT101')).toEqual({ score: 4.2, difficulty: 'lehké' })
			expect(await StudologService.getStats('XXX')).toBeNull()
		}
		expect(upstream).toHaveBeenCalledTimes(2)
		expect(await StudologService.getKnownStats(['4IT101', 'XXX', 'NEW'])).toEqual(
			new Map([
				['4IT101', { score: 4.2, difficulty: 'lehké' }],
				['XXX', null]
			])
		)
	})

	it('stops asking before the quota of the key is spent', async () => {
		upstream.mockImplementation(() => Promise.resolve(answer({ score: 4, difficulty: null })))

		const results = await Promise.allSettled(Array.from({ length: 70 }, (_, i) => StudologService.getStats(`C${i}`)))

		expect(upstream).toHaveBeenCalledTimes(40)
		expect(results.filter(r => r.status === 'rejected')).toHaveLength(30)
		await expect(StudologService.getStats('LATE')).rejects.toMatchObject({ status: 429 })
	})

	it('sends at most 50 requests in any minute, visitors and the refresh together', async () => {
		const sent: number[] = []
		upstream.mockImplementation(() => {
			sent.push(Date.now())
			return Promise.resolve(answer({ score: 4, difficulty: null }))
		})
		findDue.mockImplementation(() => Promise.resolve(Array.from({ length: 10 }, (_, i) => `J${i}`)))

		// Bursts on both sides of the full minutes, where a window that starts anew would let twice as many through.
		const start = Date.now()
		for (const [second, visitors] of [
			[0, 1],
			[57, 60],
			[61, 60],
			[118, 60],
			[122, 60]
		]) {
			vi.setSystemTime(start + second * 1000)
			await Promise.allSettled(Array.from({ length: visitors }, (_, i) => StudologService.getStats(`V${second}-${i}`)))
			await RefreshStudologRatingsJob()
		}

		const busiest = Math.max(...sent.map(first => sent.filter(at => at >= first && at < first + 60_000).length))
		expect(busiest).toBe(50)
	})

	it('keeps a share for the refresh when visitors use up theirs', async () => {
		upstream.mockImplementation(() => Promise.resolve(answer({ score: 4, difficulty: null })))
		await Promise.allSettled(Array.from({ length: 60 }, (_, i) => StudologService.getStats(`C${i}`)))
		upstream.mockClear()

		findDue.mockResolvedValue(Array.from({ length: 10 }, (_, i) => `J${i}`))
		await RefreshStudologRatingsJob()
		expect(upstream).toHaveBeenCalledTimes(10)
	})

	it('asks for nothing it cannot count, and says that this is our outage', async () => {
		vi.spyOn(redis, 'pttl').mockRejectedValueOnce(new Error('Command timed out'))
		await expect(StudologService.getStats('A')).rejects.toMatchObject({ status: 503 })
		expect(upstream).not.toHaveBeenCalled()
	})

	it('does not ask about a course we do not have', async () => {
		expect(await StudologService.getStats('NOPE1')).toBeNull()
		expect(upstream).not.toHaveBeenCalled()
		expect(stored.size).toBe(0)
	})

	it('counts the requests before a break also after it', async () => {
		upstream.mockImplementation(() => Promise.resolve(answer({ score: 4, difficulty: null })))
		for (let i = 0; i < 39; i++) await StudologService.getStats(`C${i}`)
		upstream.mockResolvedValueOnce(answer({}, { status: 429, headers: { 'Retry-After': '2' } }))
		await expect(StudologService.getStats('C39')).rejects.toMatchObject({ status: 429 })

		vi.setSystemTime(Date.now() + 3000)
		await expect(StudologService.getStats('C40')).rejects.toMatchObject({ status: 429 })
		expect(upstream).toHaveBeenCalledTimes(40)
	})

	it.each([
		['refused key', 401, {}, 3600],
		['closed door', 403, {}, 3600],
		['server error', 500, {}, 30],
		['long break', 429, { 'Retry-After': '7200' }, 7200],
		['date', 503, { 'Retry-After': new Date(Date.now() + 600_000).toUTCString() }, 500]
	])('waits long enough after a %s', async (_name, status, headers, seconds) => {
		upstream.mockResolvedValueOnce(answer({}, { status, headers }))
		await expect(StudologService.getStats('A')).rejects.toMatchObject({ status: 429 })

		upstream.mockImplementation(() => Promise.resolve(answer({ score: 4, difficulty: null })))
		vi.setSystemTime(Date.now() + (seconds - 5) * 1000)
		await expect(StudologService.getStats('B')).rejects.toMatchObject({ status: 429 })
		vi.setSystemTime(Date.now() + 200_000)
		expect(await StudologService.getStats('B')).toEqual({ score: 4, difficulty: null })
	})

	it('pauses and says so also when the failure cannot be written down', async () => {
		markFailed.mockRejectedValueOnce(new Error('Command timed out'))
		upstream.mockResolvedValueOnce(answer({}, { status: 500 }))
		await expect(StudologService.getStats('A')).rejects.toMatchObject({ status: 429 })
		await expect(StudologService.getStats('B')).rejects.toMatchObject({ status: 429 })
		expect(upstream).toHaveBeenCalledTimes(1)
	})

	it('does not follow a redirect, which could carry the key elsewhere', async () => {
		upstream.mockResolvedValueOnce(answer({ score: 4, difficulty: null }))
		await StudologService.getStats('A')
		expect(upstream.mock.calls[0][1]).toMatchObject({ redirect: 'error' })
	})

	it.each([0, 0.9, 5.1, 100, -1])('refuses the score %f, which is not on the scale', async score => {
		upstream.mockResolvedValueOnce(answer({ score, difficulty: null }))
		await expect(StudologService.getStats('A')).rejects.toMatchObject({ status: 429 })
		expect(stored.size).toBe(0)
	})

	it.each([
		['a limited answer', () => Promise.resolve(answer({}, { status: 429, headers: { 'Retry-After': '10' } }))],
		['a server error', () => Promise.resolve(answer({}, { status: 500 }))],
		['a network error', () => Promise.reject(new Error('offline'))]
	])('pauses every lookup after %s', async (_name, response) => {
		upstream.mockImplementationOnce(response)
		await expect(StudologService.getStats('4IT101')).rejects.toMatchObject({ status: 429 })
		await expect(StudologService.getStats('4IT102')).rejects.toMatchObject({ status: 429 })
		expect(upstream).toHaveBeenCalledTimes(1)
	})
})

describe('RefreshStudologRatingsJob', () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] })
		upstream.mockReset()
		stored.clear()
		redis.clear()
	})
	afterEach(() => vi.useRealTimers())

	it('replaces the ratings that are due', async () => {
		stored.set('A', { score: 2, difficulty: null })
		findDue.mockResolvedValue(['A', 'B'])
		upstream.mockImplementation(() => Promise.resolve(answer({ score: 4, difficulty: null })))

		await RefreshStudologRatingsJob()
		expect([...stored]).toEqual([
			['A', { score: 4, difficulty: null }],
			['B', { score: 4, difficulty: null }]
		])
	})

	it('stops asking when Studolog is limited, and keeps the old ratings', async () => {
		stored.set('B', { score: 2, difficulty: null })
		findDue.mockResolvedValue(['A', 'B', 'C'])
		upstream.mockResolvedValueOnce(answer({ score: 4, difficulty: null })).mockResolvedValue(answer({}, { status: 429 }))

		await RefreshStudologRatingsJob()
		expect(upstream).toHaveBeenCalledTimes(2)
		expect(stored.get('B')).toEqual({ score: 2, difficulty: null })
		expect(stored.has('C')).toBe(false)
	})

	it.each([
		['is refused', () => answer({}, { status: 422 })],
		['has an answer we cannot read', () => answer({ score: 'high' })]
	])('goes on with the others when one course %s, and puts that one aside', async (_name, broken) => {
		markFailed.mockClear()
		findDue.mockResolvedValue(['A', 'B', 'C'])
		upstream.mockResolvedValueOnce(broken()).mockImplementation(() => Promise.resolve(answer({ score: 4, difficulty: null })))

		await RefreshStudologRatingsJob()
		expect([...stored.keys()]).toEqual(['B', 'C'])
		expect(markFailed.mock.calls).toEqual([['A']])
	})

	it('keeps a known rating when Studolog does not know the course for a while', async () => {
		markFailed.mockClear()
		stored.set('A', { score: 4.5, difficulty: null })
		findDue.mockResolvedValue(['A', 'NEW'])
		upstream.mockImplementation(() => Promise.resolve(answer({}, { status: 404 })))

		await RefreshStudologRatingsJob()
		expect([...stored]).toEqual([
			['A', { score: 4.5, difficulty: null }],
			['NEW', null]
		])
		expect(markFailed.mock.calls).toEqual([['A']])
	})

	it('believes that a course has no rating once the known one has ended', async () => {
		stored.set('A', null)
		findDue.mockResolvedValue(['A'])
		upstream.mockImplementation(() => Promise.resolve(answer({}, { status: 404 })))
		markFailed.mockClear()

		await RefreshStudologRatingsJob()
		expect(stored.get('A')).toBeNull()
		expect(markFailed).not.toHaveBeenCalled()
	})

	it.each([
		['an answer we cannot read', () => answer({ rating: 4 })],
		['a 404 for rated courses', () => answer({}, { status: 404 })]
	])('pauses after %s three times in a row, and goes on when the answers are good again', async (_name, broken) => {
		const idents = Array.from({ length: 10 }, (_, i) => `J${i}`)
		const old = { score: 2, difficulty: null }
		for (const ident of idents) stored.set(ident, old)
		findDue.mockResolvedValue(idents)
		// Whatever was answered before this test, the row starts with a good answer.
		upstream.mockResolvedValueOnce(answer({ score: 4, difficulty: null })).mockImplementation(() => Promise.resolve(broken()))

		await RefreshStudologRatingsJob()
		expect(upstream).toHaveBeenCalledTimes(4)
		expect(idents.slice(1).map(ident => stored.get(ident))).toEqual(Array(9).fill(old))

		vi.setSystemTime(Date.now() + 61_000)
		upstream.mockImplementation(() => Promise.resolve(answer({ score: 5, difficulty: null })))
		await RefreshStudologRatingsJob()
		expect(stored.get('J9')).toEqual({ score: 5, difficulty: null })
	})

	it('puts the course aside when the lookup breaks, so the next run starts with another one', async () => {
		markFailed.mockClear()
		findDue.mockResolvedValue(['A', 'B'])
		upstream.mockRejectedValue(new TypeError('fetch failed'))

		await RefreshStudologRatingsJob()
		expect(upstream).toHaveBeenCalledTimes(1)
		expect(markFailed.mock.calls).toEqual([['A']])
	})

	it('deletes expired ratings even without a key, and asks for nothing', async () => {
		deleteExpired.mockClear()
		config.studolog.apiKey = ''
		await RefreshStudologRatingsJob()
		config.studolog.apiKey = 'test-key'
		expect(deleteExpired).toHaveBeenCalledTimes(1)
		expect(upstream).not.toHaveBeenCalled()
	})
})
