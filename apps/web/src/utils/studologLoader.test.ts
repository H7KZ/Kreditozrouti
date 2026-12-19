import type { StudologStatsDTO } from '@kreditozrouti/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStudologLoader } from './studologLoader'

const RATING: StudologStatsDTO = { score: 4.2, difficulty: 'lehké' }

describe('createStudologLoader', () => {
	beforeEach(() => {
		vi.useFakeTimers()
	})
	afterEach(() => {
		vi.useRealTimers()
	})

	it('does not ask for a rating that came with the courses, even if it was already waiting', async () => {
		const fetchStats = vi.fn().mockReturnValue(new Promise(() => undefined))
		const loader = createStudologLoader({ fetchStats, concurrency: 1 })

		loader.keep('A', null)
		for (const ident of ['A', 'B', 'C']) loader.request(ident)
		loader.keep('C', RATING)
		await vi.advanceTimersByTimeAsync(0)

		expect(fetchStats.mock.calls).toEqual([['B']])
		expect(loader.ratings.get('A')).toBeNull()
		expect(loader.ratings.get('C')).toEqual(RATING)
	})

	it('asks once per course while the rating is fresh, and again afterwards', async () => {
		const fetchStats = vi.fn().mockResolvedValue(RATING)
		const loader = createStudologLoader({ fetchStats, ttlMs: 1000 })

		loader.request('4IT101')
		loader.request('4IT101')
		await vi.advanceTimersByTimeAsync(0)
		loader.request('4IT101')
		expect(fetchStats).toHaveBeenCalledTimes(1)
		expect(loader.ratings.get('4IT101')).toEqual(RATING)

		await vi.advanceTimersByTimeAsync(1000)
		loader.request('4IT101')
		expect(fetchStats).toHaveBeenCalledTimes(2)
	})

	it('keeps to the parallel limit, serves an opened course first and drops rows that left the screen', async () => {
		const started: string[] = []
		const finish: (() => void)[] = []
		const loader = createStudologLoader({
			concurrency: 1,
			fetchStats: ident => {
				started.push(ident)
				return new Promise(resolve => finish.push(() => resolve(null)))
			}
		})

		for (const ident of ['A1', 'B2', 'C3', 'D4']) loader.request(ident)
		loader.cancel('B2')
		loader.request('D4', true)
		expect(started).toEqual(['A1'])

		finish[0]!()
		await vi.advanceTimersByTimeAsync(0)
		finish[1]!()
		await vi.advanceTimersByTimeAsync(0)
		expect(started).toEqual(['A1', 'D4', 'C3'])
	})

	it('keeps the request of an opened course when its row leaves the screen', async () => {
		const fetchStats = vi.fn().mockRejectedValueOnce(new Error('429')).mockResolvedValue(RATING)
		const loader = createStudologLoader({ fetchStats, pauseMs: 1000 })
		loader.request('A1')
		await vi.advanceTimersByTimeAsync(0)
		loader.cancel('A1')

		loader.request('4IT101')
		loader.request('4IT101', true)
		loader.cancel('4IT101')
		await vi.advanceTimersByTimeAsync(1000)

		expect(fetchStats.mock.calls).toEqual([['A1'], ['4IT101']])
		expect(loader.ratings.get('4IT101')).toEqual(RATING)
	})

	it('pauses after a failure, then tries again, and gives up after three attempts', async () => {
		const fetchStats = vi.fn().mockRejectedValue(new Error('429'))
		const loader = createStudologLoader({ fetchStats, pauseMs: 1000 })

		loader.request('4IT101')
		await vi.advanceTimersByTimeAsync(999)
		expect(fetchStats).toHaveBeenCalledTimes(1)

		await vi.advanceTimersByTimeAsync(10_000)
		expect(fetchStats).toHaveBeenCalledTimes(3)
		expect(loader.ratings.has('4IT101')).toBe(false)
	})
})
