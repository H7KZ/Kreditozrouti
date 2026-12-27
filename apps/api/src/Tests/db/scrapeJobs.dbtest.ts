import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { ScraperInSISCourse, ScraperInSISStudyPlan, ScraperInSISStudyPlanCourse } from '@kreditozrouti/types'
import type { Request, Response } from 'express'
import type { AddressInfo } from 'node:net'
import { mysqlConnectionOptions } from '@kreditozrouti/core/db'
import express from 'express'
import { sql } from 'kysely'
import { createConnection } from 'mysql2/promise'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mysql, queueRedis, redis } from '@api/clients'
import { CourseScraperController } from '@api/Controllers/Scraper/CourseScraperController'
import { withDeadlockRetry } from '@api/Jobs/helpers'
import ScraperResponseInSISCourseJob from '@api/Jobs/ScraperResponseInSISCourseJob'
import ScraperResponseInSISGapSweepJob from '@api/Jobs/ScraperResponseInSISGapSweepJob'
import ScraperResponseInSISStudyPlanJob from '@api/Jobs/ScraperResponseInSISStudyPlanJob'
import { withCache } from '@api/Middlewares/CacheMiddleware'
import CourseService from '@api/Services/CourseService'
import { onceCourseUpdated } from '@api/Services/CourseUpdatesService'
import { finishCacheFlushes } from '@api/Services/ResponseCacheService'
import StudyPlanService from '@api/Services/StudyPlanService'
import { migrate } from './support'

/** It queues requests to InSIS. */
vi.mock('@api/Services/ScraperService', () => ({ default: { sweepMissingCourses: () => Promise.resolve({ missing: 0 }) } }))

const fixture = JSON.parse(
	readFileSync(path.join(import.meta.dirname, '../../../../../fixtures/courses/course-1BP403.scraper.json'), 'utf8')
) as ScraperInSISCourse

/** A scraped course with one class in the given room. The room stands for "which version of the page is this". */
function scraped(room: string, values: Partial<ScraperInSISCourse> = {}): ScraperInSISCourse {
	const slot = { type: 'Přednáška', frequency: 'weekly', date: null, day: 'Pondělí', time_from: '09:15', time_to: '10:45', location: room }
	return {
		...fixture,
		id: 1,
		ident: 'T1',
		title: 'Test',
		period: 'ZS 2026/2027',
		faculty: { ident: 'FIS', title: null },
		timetable: [{ lecturer: null, capacity: 30, note: null, slots: [slot] }],
		content_hash_cs: `cs-${room}`,
		content_hash_en: `en-${room}`,
		...values
	}
}

const saveCourse = (course: ScraperInSISCourse, scraped_at?: string) =>
	ScraperResponseInSISCourseJob({ type: 'InSIS:Course', course, scraped_at } as Parameters<typeof ScraperResponseInSISCourseJob>[0])

/** The course search as the web app uses it, without the parts that would start queues. */
const app = express()
app.post('/courses', express.json(), withCache(300), async (req, res) => {
	const { courses } = await CourseService.getCoursesWithRelations(req.body)
	res.json(courses.flatMap(course => course.units.flatMap(unit => unit.slots.map(slot => slot.location))))
})
const server = app.listen(0)

async function roomsShown(id = 1): Promise<string[]> {
	const { port } = server.address() as AddressInfo
	const response = await fetch(`http://127.0.0.1:${port}/courses`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ ids: [id], limit: 1 })
	})
	return (await response.json()) as string[]
}

/** What a waiting page sees when its refresh is reported as finished. */
async function shownWhenDone(id: number, refresh: () => Promise<unknown>): Promise<{ status: string; rooms: string[] }> {
	const finished = new Promise<{ status: string; rooms: string[] }>((resolve, reject) => {
		void onceCourseUpdated(id, update => void roomsShown(id).then(rooms => resolve({ status: update.status, rooms }), reject))
			.then(refresh)
			.catch(reject)
	})
	return finished
}

beforeAll(async () => {
	await migrate()
})
afterAll(() => {
	server.close()
})

beforeEach(async () => {
	await finishCacheFlushes()
	for (const table of ['insis_study_plans_courses', 'insis_study_plans_course_idents', 'insis_courses_units_slots', 'insis_courses_units'] as const)
		await mysql.deleteFrom(table).execute()
	for (const table of ['insis_courses_assessments', 'insis_courses_lecturers', 'insis_courses', 'insis_study_plans'] as const)
		await mysql.deleteFrom(table).execute()
	await redis.flushdb()
})

describe('a scraped course', () => {
	it('is stored, and the same result again adds nothing', async () => {
		await saveCourse(scraped('A 1'))
		const counts = async () => {
			const { rows } = await sql`SELECT (SELECT COUNT(*) FROM insis_courses) AS courses, (SELECT COUNT(*) FROM insis_courses_units) AS units,
				(SELECT COUNT(*) FROM insis_courses_units_slots) AS slots, (SELECT COUNT(*) FROM insis_courses_assessments) AS assessments`.execute(mysql)
			return rows[0]
		}
		const first = await counts()
		expect(first).toMatchObject({ courses: 1, units: 1, slots: 1 })

		await saveCourse(scraped('A 1'))
		expect(await counts()).toEqual(first)

		await saveCourse(scraped('A 2'))
		expect(await counts()).toEqual(first)
		expect(await roomsShown()).toEqual(['A 2'])
	})

	it('remembers which classes InSIS lists exceptions for', async () => {
		const [unit] = scraped('A 1').timetable!
		const older = { lecturer: null, capacity: null, note: null, slots: unit.slots }
		await saveCourse(scraped('A 1', { timetable: [{ ...unit, has_exceptions: true }, { ...unit, has_exceptions: false }, older] }))
		const { courses } = await CourseService.getCoursesWithRelations({ ids: [1], limit: 1, offset: 0 })
		expect(courses[0].units.map(({ has_exceptions }) => has_exceptions)).toEqual([true, false, false])
	})

	it('keeps its timetable when the page had no timetable section', async () => {
		await saveCourse(scraped('A 1'))
		await saveCourse(scraped('A 2', { timetable: null }))
		expect(await roomsShown()).toEqual(['A 1'])
	})

	it('is deleted with its timetable only when a second report confirms that it is gone', async () => {
		const gone = () => ScraperResponseInSISCourseJob({ type: 'InSIS:Course', course: null, course_id: 1 })
		await saveCourse(scraped('A 1'))

		await gone()
		await gone()
		expect(await roomsShown()).toEqual(['A 1'])

		await finishCacheFlushes()
		await redis.set('scrape:not-found:1', Date.now() - 21 * 60 * 60 * 1000)
		expect(await shownWhenDone(1, gone)).toEqual({ status: 'deleted', rooms: [] })
		expect(await mysql.selectFrom('insis_courses_units').select('id').execute()).toEqual([])
	})
})

describe('results that arrive out of order', () => {
	const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

	it('leave the newest one stored', async () => {
		await saveCourse(scraped('new'), minutesAgo(1))
		await saveCourse(scraped('old'), minutesAgo(30))
		expect(await roomsShown()).toEqual(['new'])

		await finishCacheFlushes()
		await saveCourse(scraped('newer'), minutesAgo(0))
		expect(await roomsShown()).toEqual(['newer'])
	})

	it('leave the newest one stored when two workers save them at once', async () => {
		await saveCourse(scraped('first'), minutesAgo(60))
		for (let round = 0; round < 10; round++) {
			const [older, newer] = [minutesAgo(40 - 2 * round), minutesAgo(39 - 2 * round)]
			const both = [() => saveCourse(scraped(`old ${round}`), older), () => saveCourse(scraped(`new ${round}`), newer)]
			if (round % 2) both.reverse()
			await Promise.all(both.map(save => withDeadlockRetry(save)))
			const { rows } = await sql<{ location: string }>`SELECT location FROM insis_courses_units_slots`.execute(mysql)
			expect(rows).toEqual([{ location: `new ${round}` }])
		}
	})
})

describe('an older report that a course is gone', () => {
	it('does not delete a page that is saved while it is handled', async () => {
		const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000)
		await saveCourse(scraped('old'), hoursAgo(30).toISOString())
		await redis.set('scrape:not-found:1', hoursAgo(25).getTime())

		// The job stops right after it read that this is the second report.
		let release = () => undefined as void
		const held = new Promise<void>(resolve => (release = resolve))
		const get = queueRedis.get.bind(queueRedis)
		const spy = vi.spyOn(queueRedis, 'get').mockImplementationOnce(async key => {
			const value = await get(key)
			await held
			return value
		})
		const gone = ScraperResponseInSISCourseJob({ type: 'InSIS:Course', course: null, course_id: 1, scraped_at: hoursAgo(1).toISOString() })
		await vi.waitFor(() => expect(spy).toHaveBeenCalled())
		await saveCourse(scraped('new'), hoursAgo(0).toISOString())
		release()
		await gone
		spy.mockRestore()

		await finishCacheFlushes()
		expect(await roomsShown()).toEqual(['new'])
	})
})

describe('a page that waits for a refresh', () => {
	it('gets the new data when the message comes, even while other courses are being refreshed', async () => {
		for (const [index, room] of ['A 1', 'A 2'].entries()) {
			const shown = await shownWhenDone(1, () => saveCourse(scraped(room)))
			expect(shown, `refresh ${index + 1}`).toEqual({ status: 'done', rooms: [room] })
		}
	})

	it('gets the new data when the result was stored by a run that stopped before it dropped the old answer', async () => {
		await saveCourse(scraped('A 1'))
		expect(await roomsShown()).toEqual(['A 1'])
		await sql`UPDATE insis_courses_units_slots SET location = 'A 2'`.execute(mysql)
		await sql`UPDATE insis_courses SET content_hash_cs = 'cs-A 2', content_hash_en = 'en-A 2'`.execute(mysql)

		expect(await shownWhenDone(1, () => saveCourse(scraped('A 2')))).toEqual({ status: 'done', rooms: ['A 2'] })
	})

	it('gets the new data when the course was scraped just before it asked, and later without dropping answers again', async () => {
		await saveCourse(scraped('A 1'), new Date(Date.now() - 1000).toISOString())
		await finishCacheFlushes()
		expect(await roomsShown()).toEqual(['A 1'])
		await saveCourse(scraped('A 2'), new Date().toISOString())
		expect(await roomsShown(), 'the flush waits for its interval').toEqual(['A 1'])

		const roomsAtTheEnd = () =>
			new Promise<string[]>((resolve, reject) => {
				const req = Object.assign(new EventEmitter(), { params: { id: '1' } })
				const write = (chunk: string) => void (chunk.startsWith('event: complete') && roomsShown().then(resolve, reject))
				const res = { setHeader: vi.fn(), flushHeaders: vi.fn(), write, end: vi.fn() }
				CourseScraperController.status(req as unknown as Request, res as unknown as Response).catch(reject)
			})
		expect(await roomsAtTheEnd()).toEqual(['A 2'])

		await sql`UPDATE insis_courses SET updated_at = updated_at - INTERVAL 1 MINUTE`.execute(mysql)
		const scan = vi.spyOn(queueRedis, 'scan')
		await roomsAtTheEnd()
		expect(scan).not.toHaveBeenCalled()
		scan.mockRestore()
	}, 20_000)

	it('is shown even when a search that began before it ends after it', async () => {
		await saveCourse(scraped('A'))
		await finishCacheFlushes()

		let release = () => undefined as void
		const held = new Promise<void>(resolve => (release = resolve))
		const search = CourseService.getCoursesWithRelations.bind(CourseService)
		const spy = vi.spyOn(CourseService, 'getCoursesWithRelations').mockImplementationOnce(async (...args) => {
			const old = await search(...args)
			await held
			return old
		})
		const slowSearch = roomsShown()
		await vi.waitFor(() => expect(spy).toHaveBeenCalled())
		await new Promise(resolve => setTimeout(resolve, 300))

		await saveCourse(scraped('B'))
		await finishCacheFlushes()
		release()
		expect(await slowSearch).toEqual(['A'])
		// The answer is stored after it was sent.
		await new Promise(resolve => setTimeout(resolve, 300))
		expect(await roomsShown()).toEqual(['B'])
	})

	it('does not make Redis scan its keys for every course of a full scrape', async () => {
		const scan = vi.spyOn(queueRedis, 'scan')
		for (let id = 1; id <= 20; id++) await saveCourse(scraped('A 1', { id, ident: `T${id}` }))
		const flushes = () => scan.mock.calls.filter(call => String(call).startsWith('0,MATCH,cache:*')).length
		expect(flushes()).toBeLessThanOrEqual(1)

		await finishCacheFlushes()
		expect(flushes()).toBeGreaterThan(0)
		scan.mockRestore()
	})
})

describe('a scraped study plan', () => {
	const entry = (ident: string): ScraperInSISStudyPlanCourse => ({ id: null, url: null, ident, group: 'faculty_specific', category: 'compulsory' })
	const plan = (...idents: string[]): ScraperInSISStudyPlan => ({
		id: 1,
		url: 'https://example.test/plan',
		ident: 'P-1',
		title: 'Plan',
		faculty: { ident: 'FIS', title: null },
		semester: 'ZS',
		year: 2026,
		level: 'bakalářský',
		mode_of_study: 'prezenční',
		study_length: '3 roky',
		courses: idents.map(entry)
	})
	const savePlan = (...idents: string[]) => ScraperResponseInSISStudyPlanJob({ type: 'InSIS:StudyPlan', plan: plan(...idents) })

	const listed = async () => {
		const codes = await mysql.selectFrom('insis_study_plans_course_idents').select('course_ident').orderBy('course_ident').execute()
		const links = await mysql.selectFrom('insis_study_plans_courses').select('course_ident').orderBy('course_ident').execute()
		return { codes: codes.map(row => row.course_ident), links: links.map(row => row.course_ident) }
	}

	afterEach(async () => {
		await sql`DROP TRIGGER IF EXISTS refuse_unlink`.execute(mysql)
	})

	beforeEach(async () => {
		for (const [index, ident] of ['T1', 'T2', 'T3'].entries()) await saveCourse(scraped('A 1', { id: index + 1, ident }))
		await savePlan('T1', 'T2')
	})

	it('replaces the list of courses', async () => {
		await savePlan('T1', 'T3')
		expect(await listed()).toEqual({ codes: ['T1', 'T3'], links: ['T1', 'T3'] })
	})

	it('is stored completely or not at all', async () => {
		// MySQL refuses the second of the two deletes, as a deadlock or a lost connection would.
		await sql`CREATE TRIGGER refuse_unlink BEFORE DELETE ON insis_study_plans_courses FOR EACH ROW SIGNAL SQLSTATE '45000'`.execute(mysql)
		await expect(savePlan('T1', 'T3')).rejects.toThrow()
		expect(await listed()).toEqual({ codes: ['T1', 'T2'], links: ['T1', 'T2'] })

		await sql`DROP TRIGGER refuse_unlink`.execute(mysql)
		await savePlan('T1', 'T3')
		expect(await listed()).toEqual({ codes: ['T1', 'T3'], links: ['T1', 'T3'] })
	})

	it('is stored by the repeat after a deadlock', async () => {
		await sql`CREATE TRIGGER refuse_unlink BEFORE DELETE ON insis_study_plans_courses FOR EACH ROW
			SIGNAL SQLSTATE '40001' SET MYSQL_ERRNO = 1213, MESSAGE_TEXT = 'Deadlock found'`.execute(mysql)
		let attempts = 0
		await withDeadlockRetry(async () => {
			attempts++
			try {
				await savePlan('T1', 'T3')
			} catch (error) {
				await sql`DROP TRIGGER refuse_unlink`.execute(mysql)
				throw error
			}
		})
		expect(attempts).toBe(2)
		expect(await listed()).toEqual({ codes: ['T1', 'T3'], links: ['T1', 'T3'] })
	})

	it('drops a link whose code an interrupted write has already removed', async () => {
		await mysql.deleteFrom('insis_study_plans_course_idents').where('course_ident', '=', 'T2').execute()
		await savePlan('T1')
		expect(await listed()).toEqual({ codes: ['T1'], links: ['T1'] })
	})

	it('lists a new course that is saved at the same time', async () => {
		// Somebody holds a link of the plan, so the plan waits in the middle of its transaction.
		const other = await createConnection(mysqlConnectionOptions(process.env.MYSQL_URI!))
		await other.query('BEGIN')
		await other.query('SELECT id FROM insis_study_plans_courses FOR UPDATE')
		const saving = savePlan('T1', 'T2', 'T4')
		try {
			await vi.waitFor(
				async () => {
					const [waiting] = await other.query("SELECT 1 FROM information_schema.innodb_trx WHERE trx_state = 'LOCK WAIT'")
					expect(waiting).toHaveLength(1)
				},
				{ timeout: 5000, interval: 200 }
			)
			await saveCourse(scraped('A 1', { id: 4, ident: 'T4' }))
		} finally {
			await other.end()
			await saving
		}

		expect((await listed()).links).toEqual(['T1', 'T2', 'T4'])
	})

	it('gets back the links it lost to stored courses, each to the newest semester', async () => {
		await savePlan('T1', 'T2', 'NOT_STORED')
		await saveCourse(scraped('A 1', { id: 20, ident: 'T2', period: 'LS 2026/2027' }))
		await mysql.deleteFrom('insis_study_plans_courses').where('course_ident', '=', 'T2').execute()
		await ScraperResponseInSISGapSweepJob()

		const links = await mysql.selectFrom('insis_study_plans_courses').select(['course_ident', 'course_id', 'category']).orderBy('course_ident').execute()
		expect(links).toEqual([
			{ course_ident: 'T1', course_id: 1, category: 'compulsory' },
			{ course_ident: 'T2', course_id: 20, category: 'compulsory' }
		])
	})

	it('is counted in the plan search once it is stored', async () => {
		const years = async () => (await StudyPlanService.getStudyPlanFacets({ limit: 20, offset: 0, sort_by: 'ident', sort_dir: 'asc' })).years
		expect(await years()).toEqual([{ value: 2026, count: 1 }])
		await ScraperResponseInSISStudyPlanJob({ type: 'InSIS:StudyPlan', plan: { ...plan('T1'), year: 2027 } })
		await finishCacheFlushes()
		expect(await years()).toHaveLength(2)
	})
})
