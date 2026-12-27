import type { Response as ExpressResponse, Request } from 'express'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@api/Services/StudologRatingStore', () => ({
	StudologRatingStore: { find: () => Promise.resolve(new Map()), isCourse: () => Promise.resolve(true), markFailed: () => Promise.resolve() }
}))
vi.mock('@api/Services/StudologQuota', () => ({ StudologQuota: { take: () => Promise.resolve(true), pause: () => Promise.resolve() } }))
vi.mock('@api/logger', () => ({ logger: { warn: vi.fn() } }))
vi.mock('@api/Config/Config', () => ({ default: { studolog: { apiKey: 'test-key' }, build: { version: 'test', commit: 'test' } } }))

const upstream = vi.fn<typeof fetch>()
vi.stubGlobal('fetch', upstream)

const { default: StudologService } = await import('../Services/StudologService')
const { metricsHandler } = await import('../metrics')

async function page(): Promise<string> {
	let body = ''
	await metricsHandler({ headers: {} } as Request, { set: () => undefined, send: (text: string) => (body = text) } as unknown as ExpressResponse)
	return body
}

describe('Studolog answers in the metrics', () => {
	it('counts a refused key from the first refusal on', async () => {
		// An alert compares with the value before, so the series has to exist before anything is refused.
		expect(await page()).toContain('studolog_responses_total{status="401"} 0')

		upstream.mockResolvedValueOnce(new Response('{}', { status: 401 }))
		await expect(StudologService.getStats('4IT101')).rejects.toMatchObject({ status: 429 })

		expect(await page()).toContain('studolog_responses_total{status="401"} 1')
	})
})
