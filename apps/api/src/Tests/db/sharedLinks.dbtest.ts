import type { AddressInfo } from 'node:net'
import express from 'express'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { redis } from '@api/clients'
import ErrorHandler from '@api/Handlers/ErrorHandler'
import { bugReportRateLimit } from '@api/Middlewares/RateLimitMiddleware'
import ICalRoutes from '@api/Routes/ICalRoutes'
import ShareRoutes from '@api/Routes/ShareRoutes'
import { finishCacheFlushes, flushResponseCaches } from '@api/Services/ResponseCacheService'

const app = express()
app.set('trust proxy', 1)
app.use('/share', ShareRoutes)
app.use('/ical', ICalRoutes)
app.get('/limited', bugReportRateLimit, (_req, res) => res.json({}))
app.use(ErrorHandler)
const server = app.listen(0)
afterAll(() => {
	server.close()
})

const request = (route: string, body?: object, address = '192.0.2.1') =>
	fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${route}`, {
		method: body ? 'POST' : 'GET',
		headers: { 'content-type': 'application/json', 'x-forwarded-for': address },
		body: body && JSON.stringify(body)
	})

const unit = {
	courseId: 1,
	courseIdent: '4IT101',
	courseTitle: 'Test',
	courseTitleCs: 'Test',
	courseTitleEn: 'Test',
	unitId: 1,
	unitType: 'lecture',
	slotId: 1,
	day: 'monday',
	timeFrom: 555,
	timeTo: 645
}
const calendar = {
	units: [unit],
	configs: [{ slotId: 1, title: 'Test', location: 'SB 1', description: '' }],
	semesterStart: '2026-09-14',
	semesterEnd: '2026-12-12'
}

async function create(route: string, body: object): Promise<string> {
	const response = await request(route, body)
	expect(response.status).toBe(201)
	return ((await response.json()) as { id: string }).id
}

beforeEach(async () => {
	await redis.flushdb()
})

describe('share and calendar links', () => {
	it('still open after the cached answers are dropped', async () => {
		const share = await create('/share', { units: [unit] })
		const ical = await create('/ical', calendar)
		await redis.set('cache:answer', '1')
		await redis.set('course:facets:answer', '1')
		await redis.set('studyplan:facets:answer', '1')
		await redis.set('studolog:answer', '1')

		const flushed = flushResponseCaches()
		await finishCacheFlushes()
		await flushed

		expect(await redis.keys('*:answer')).toEqual(['studolog:answer'])
		expect(await (await request(`/share/${share}`)).json()).toMatchObject({ units: [unit] })
		expect(await (await request(`/ical/${ical}`)).text()).toContain('BEGIN:VEVENT')
	})

	it('live for 180 days from the last visit', async () => {
		const id = await create('/share', { units: [unit] })
		await redis.expire(`share:${id}`, 60)
		await request(`/share/${id}`)
		expect(await redis.ttl(`share:${id}`)).toBeGreaterThan(179 * 24 * 60 * 60)
	})
})

describe('the limit per address', () => {
	it('refuses after the budget, for that address only, and ends by itself', async () => {
		const statuses = async (address: string) => {
			const seen: number[] = []
			for (let attempt = 0; attempt < 6; attempt++) seen.push((await request('/limited', undefined, address)).status)
			return seen
		}
		expect(await statuses('192.0.2.1')).toEqual([200, 200, 200, 200, 200, 429])
		expect((await request('/limited', undefined, '192.0.2.2')).status).toBe(200)

		const keys = await redis.keys('*')
		expect(keys.sort()).toEqual(['limit:bugReport:192.0.2.1', 'limit:bugReport:192.0.2.2'])
		for (const key of keys) expect(await redis.ttl(key)).toBeGreaterThan(0)
	})
})
