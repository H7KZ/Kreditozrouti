import { EventEmitter } from 'node:events'
import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'

class Subscriber extends EventEmitter {
	psubscribe = vi.fn(() => Promise.resolve())
	disconnect = vi.fn()
}

const subscriber = new Subscriber()
const createRedisSubscriber = vi.fn(() => subscriber)

vi.mock('@api/clients', () => ({ createRedisSubscriber }))
vi.mock('@api/logger', () => ({ logger: { error: vi.fn() } }))
vi.mock('@api/Services/ResponseCacheService', () => ({ flushAnswersBefore: vi.fn() }))
vi.mock('@api/Services/CourseRefreshService', () => ({ CourseRefreshService: { freshRow: () => Promise.resolve(null) } }))

let CourseScraperController: (typeof import('../Controllers/Scraper/CourseScraperController'))['CourseScraperController']

// The connection is opened once and then kept, so every test starts with modules that have none.
beforeEach(async () => {
	vi.resetModules()
	subscriber.removeAllListeners()
	createRedisSubscriber.mockClear()
	;({ CourseScraperController } = await import('../Controllers/Scraper/CourseScraperController'))
})

const report = (courseId: number, status: string) =>
	subscriber.emit('pmessage', 'course:updated:*', `course:updated:${courseId}`, JSON.stringify({ status, courseId }))

async function open(id: string) {
	const req = Object.assign(new EventEmitter(), { params: { id } })
	const written: string[] = []
	const res = { setHeader: vi.fn(), flushHeaders: vi.fn(), write: (chunk: string) => written.push(chunk), end: vi.fn() }
	await CourseScraperController.status(req as unknown as Request, res as unknown as Response)
	return { req, res, events: () => written.map(chunk => /^event: (\w+)/.exec(chunk)?.[1]) }
}

describe('scrape status stream', () => {
	it('shares one Redis connection between streams', async () => {
		const streams = await Promise.all([open('5'), open('6'), open('7')])

		expect(createRedisSubscriber).toHaveBeenCalledOnce()
		streams.forEach(stream => stream.req.emit('close'))
	})

	it('completes only the stream of the updated course', async () => {
		const mine = await open('1')
		const other = await open('2')
		report(1, 'done')

		expect(mine.events()).toEqual(['progress', 'complete'])
		expect(mine.res.end).toHaveBeenCalledOnce()
		expect(other.events()).toEqual(['progress'])
		other.req.emit('close')
	})

	it('ends with an error as soon as the scraper gives up', async () => {
		const stream = await open('3')
		report(3, 'failed')
		report(3, 'done')

		expect(stream.events()).toEqual(['progress', 'error'])
		expect(stream.res.end).toHaveBeenCalledOnce()
	})

	it('writes nothing after the visitor left', async () => {
		const stream = await open('4')
		stream.req.emit('close')
		report(4, 'done')

		expect(stream.events()).toEqual(['progress'])
	})

	it('refuses an id that is not a number', async () => {
		await expect(open('abc')).rejects.toMatchObject({ status: 403 })
	})
})
