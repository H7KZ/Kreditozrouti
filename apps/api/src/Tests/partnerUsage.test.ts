import type { UsageCounterStore, UsageCounts, UsageRow, UsageSink } from '@kreditozrouti/core/partner-api'
import { flushCompletedHours, recordUsage } from '@kreditozrouti/core/partner-api'
import { beforeEach, expect, it } from 'vitest'

const hours = new Map<string, Record<string, UsageCounts>>()
const store: UsageCounterStore = {
	record: (hour, field, durationMs) => {
		const counts = hours.get(hour) ?? {}
		const { count, durationMs: before } = counts[field] ?? { count: 0, durationMs: 0 }
		hours.set(hour, { ...counts, [field]: { count: count + 1, durationMs: before + durationMs } })
		return Promise.resolve()
	},
	listHours: () => Promise.resolve([...hours.keys()]),
	readHour: hour => Promise.resolve(hours.get(hour) ?? {}),
	dropHour: hour => Promise.resolve(void hours.delete(hour))
}

const written: UsageRow[] = []
const sink: UsageSink = { addHourly: rows => Promise.resolve(void written.push(...rows)) }

const at = (time: string) => new Date(`2026-12-26T${time}:00Z`)
const request = (time: string, status = 200) => recordUsage(store, { consumerId: 1, keyId: 2, route: '/v1/courses/:id', status, durationMs: 10.4 }, at(time))

beforeEach(() => {
	hours.clear()
	written.length = 0
})

it('writes every finished hour once and leaves the running one alone', async () => {
	for (const time of ['10:01', '10:59', '11:30', '12:02']) await request(time)
	await request('10:30', 404)

	expect(await flushCompletedHours(store, sink, at('12:05'))).toBe(3)
	const row = { consumerId: 1, keyId: 2, route: '/v1/courses/:id' }
	expect(written).toEqual([
		{ ...row, hour: '2026-12-26 10:00:00', statusClass: 2, requestCount: 2, totalDurationMs: 21 },
		{ ...row, hour: '2026-12-26 10:00:00', statusClass: 4, requestCount: 1, totalDurationMs: 10 },
		{ ...row, hour: '2026-12-26 11:00:00', statusClass: 2, requestCount: 1, totalDurationMs: 10 }
	])

	expect(await flushCompletedHours(store, sink, at('12:06'))).toBe(0)
	expect(await flushCompletedHours(store, sink, at('13:05'))).toBe(1)
	expect(written.map(({ requestCount }) => requestCount)).toEqual([2, 1, 1, 1])
})

it('keeps an hour that could not be written for the next run', async () => {
	await request('10:01')
	await request('11:01')
	let calls = 0
	const failing: UsageSink = { addHourly: rows => (++calls === 2 ? Promise.reject(new Error('MySQL is away')) : sink.addHourly(rows)) }

	await expect(flushCompletedHours(store, failing, at('12:05'))).rejects.toThrow('MySQL is away')
	await flushCompletedHours(store, sink, at('13:05'))
	expect(written.map(({ hour }) => hour)).toEqual(['2026-12-26 10:00:00', '2026-12-26 11:00:00'])
})
