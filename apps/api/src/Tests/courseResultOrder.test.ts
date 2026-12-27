import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { ScraperInSISCourse } from '@kreditozrouti/types'
import type { CompiledQuery } from 'kysely'
import { DummyDriver, Kysely, MysqlAdapter, MysqlIntrospector, MysqlQueryCompiler } from 'kysely'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const written: CompiledQuery[] = []
let stored: { last_scraped_at: Date } | null = null
/** What a second job stores between the first look at the row and the transaction. */
let storedMeanwhile: { last_scraped_at: Date } | null = null

class CourseDriver extends DummyDriver {
	override acquireConnection() {
		return Promise.resolve({
			executeQuery: (query: CompiledQuery) => {
				if (!query.sql.startsWith('select')) {
					written.push(query)
					return Promise.resolve({ rows: [], insertId: 1n } as never)
				}
				const row = query.sql.includes('from `insis_courses`') ? stored : null
				if (row && storedMeanwhile) stored = storedMeanwhile
				return Promise.resolve({ rows: row ? [row] : [] } as never)
			},
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			streamQuery: async function* () {}
		})
	}
}

const mysql = new Kysely<never>({
	dialect: {
		createAdapter: () => new MysqlAdapter(),
		createDriver: () => new CourseDriver(),
		createIntrospector: kysely => new MysqlIntrospector(kysely),
		createQueryCompiler: () => new MysqlQueryCompiler()
	}
})
const keys = new Map<string, string>()
const redis = {
	publish: vi.fn<(channel: string, message: string) => Promise<number>>(() => Promise.resolve(1)),
	get: (key: string) => Promise.resolve(keys.get(key) ?? null),
	set: (key: string, value: string | number) => Promise.resolve(void keys.set(key, String(value))),
	del: (key: string) => Promise.resolve(keys.delete(key))
}
vi.doMock('@api/clients', () => ({ mysql, queueRedis: redis }))
vi.mock('@api/Context/LoggerJobContext', () => ({ default: { add: vi.fn() } }))
vi.doMock('@api/Services/ResponseCacheService', () => ({ publishCourseUpdate: (update: object) => redis.publish('', JSON.stringify(update)) }))

const { default: storeCourse } = await import('../Jobs/ScraperResponseInSISCourseJob')

const course = JSON.parse(
	readFileSync(path.join(import.meta.dirname, '../../../../fixtures/courses/course-1BP403.scraper.json'), 'utf-8')
) as ScraperInSISCourse
const store = (scraped_at: string | undefined, result: ScraperInSISCourse | null = course) =>
	storeCourse({ type: 'InSIS:Course', course_id: course.id, course: result, scraped_at })
const reports = () => redis.publish.mock.calls.map(([, message]) => (JSON.parse(message) as { status: string }).status)

beforeEach(() => {
	written.length = 0
	keys.clear()
	stored = null
	storedMeanwhile = null
	redis.publish.mockClear()
})

describe('results that arrive out of order', () => {
	it('stores when the page was read, not when it was saved', async () => {
		await store('2026-12-26T10:00:00.500Z')
		const insert = written.find(query => query.sql.startsWith('insert into `insis_courses`'))
		expect(insert?.parameters).toContain('2026-12-26 10:00:00')
	})

	it('writes nothing when a newer scrape is stored, and still tells whoever waits', async () => {
		stored = { last_scraped_at: new Date('2026-12-26T10:00:00Z') }
		await store('2026-12-26T09:00:00.000Z')
		expect(written).toEqual([])
		expect(reports()).toEqual(['done'])
	})

	it('notices a newer scrape that is stored at the same moment', async () => {
		stored = { last_scraped_at: new Date('2026-12-26T08:00:00Z') }
		storedMeanwhile = { last_scraped_at: new Date('2026-12-26T10:00:00Z') }
		await store('2026-12-26T09:00:00.000Z')
		expect(written.filter(query => query.sql.includes('`insis_courses`'))).toEqual([])
		expect(reports()).toEqual(['done'])
	})

	it('can repeat the newest result', async () => {
		stored = { last_scraped_at: new Date('2026-12-26T09:00:00Z') }
		await store('2026-12-26T09:00:00.700Z')
		expect(written.some(query => query.sql.startsWith('insert into `insis_courses`'))).toBe(true)
	})

	it('ignores an old report that the course is gone', async () => {
		stored = { last_scraped_at: new Date('2026-12-26T10:00:00Z') }
		await store('2026-12-26T09:00:00.000Z', null)
		expect(keys.size).toBe(0)
	})

	it('does not take a repeated report for the second one that confirms the course is gone', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T09:01:00Z') })
		stored = { last_scraped_at: new Date('2026-12-20T00:00:00Z') }
		await store('2026-12-26T09:00:00.000Z', null)
		vi.setSystemTime(new Date('2026-12-27T09:00:00Z'))
		await store('2026-12-26T09:00:00.000Z', null)
		expect(written).toEqual([])

		await store('2026-12-27T09:00:00.000Z', null)
		expect(written.some(query => query.sql.startsWith('delete from `insis_courses`'))).toBe(true)
		vi.useRealTimers()
	})
})
