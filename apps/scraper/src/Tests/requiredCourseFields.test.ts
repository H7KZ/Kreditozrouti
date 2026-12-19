import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { ScraperInSISCourse } from '@kreditozrouti/types'
import { describe, expect, it, vi } from 'vitest'
import { missingRequiredFields } from '../Jobs/ScraperRequestInSISCourseJob'

vi.mock('@scraper/bullmq', () => ({ scraper: {} }))
vi.mock('@scraper/Services/InSISRateLimitService', () => ({}))

const fixturesDir = path.join(import.meta.dirname, '../../../../fixtures/courses')
const load = (file: string) => JSON.parse(readFileSync(path.join(fixturesDir, file), 'utf-8')) as ScraperInSISCourse

describe('missingRequiredFields', () => {
	it.each(readdirSync(fixturesDir).filter(file => file.endsWith('.scraper.json')))('accepts %s', file => {
		// Pages saved before InSIS always printed the timetable section are covered by the extractor tests.
		expect(missingRequiredFields({ ...load(file), timetable: [] })).toEqual([])
	})

	it('names what a page without its usual labels lacks', () => {
		const course = { ...load('course-4ME401.scraper.json'), ident: null, faculty: null, period: null, timetable: null } as unknown as ScraperInSISCourse

		expect(missingRequiredFields(course)).toEqual(['ident', 'faculty', 'period', 'timetable'])
	})
})
