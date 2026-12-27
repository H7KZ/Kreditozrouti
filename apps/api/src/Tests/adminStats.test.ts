import type { AdminStatsResponse } from '@kreditozrouti/types'
import type { Request, Response } from 'express'
import { expect, it, vi } from 'vitest'

const queueOf = vi.hoisted(() => (failed: number) => ({
	getJobCounts: () => Promise.resolve({ failed }),
	getFailed: () => Promise.resolve([]),
	getCompleted: () => Promise.resolve([])
}))
vi.mock('@api/bullmq', () => ({
	scraper: {
		queue: { request: queueOf(0), response: queueOf(7) },
		listSchedulers: () => Promise.resolve([{ key: 'usage', pattern: '5 * * * *', next: 0 }])
	}
}))
vi.mock('@api/Services/ErrorLogService', () => ({ ErrorLogService: { hourly: () => Promise.resolve([]), recent: () => Promise.resolve([]) } }))
/** A database without rows, whatever is asked. */
vi.mock('@api/clients', () => {
	const query: object = new Proxy(
		{},
		{
			get: (_target, name) => {
				if (name === 'execute') return () => Promise.resolve([])
				if (name === 'executeTakeFirst') return () => Promise.resolve(undefined)
				return () => query
			}
		}
	)
	return { mysql: query }
})
const { default: AdminStatsController } = await import('../Controllers/Admin/AdminStatsController')

it('shows results that could not be stored, not only pages that could not be fetched', async () => {
	let answer: AdminStatsResponse | undefined
	await AdminStatsController({} as Request, { json: (body: AdminStatsResponse) => (answer = body) } as unknown as Response)
	expect(answer?.queue).toMatchObject({ request: { failed: 0 }, response: { failed: 7 } })
	expect(answer?.schedulers.map(({ id }) => id)).toEqual(['usage'])
})
