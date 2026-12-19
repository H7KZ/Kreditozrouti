import { readdirSync } from 'node:fs'
import path from 'node:path'
import type { ScraperInSISCourse, ScraperInSISCourseAssessmentMethod } from '@kreditozrouti/core/queue.js'
import { describe, expect, it } from 'vitest'
import { buildAssessmentRows, buildCoursePayload, buildSlotShape, periodScore } from '@api/Jobs/ScraperResponseInSISCourseJob.js'
import { makeFixtureLoaders } from './helpers.js'

const fixturesDir = path.join(import.meta.dirname, '../../../../fixtures/courses')
const { load, expected } = makeFixtureLoaders(fixturesDir)

const fixtures = readdirSync(fixturesDir).filter(f => /^course-.+\.scraper\.json$/.test(f))

describe('ScraperResponseInSISCourseJob: parsing', () => {
	it.each(fixtures)('%s', file => {
		const scraperOutput: ScraperInSISCourse = JSON.parse(load(file))
		const facultyId = scraperOutput.faculty?.ident ?? null
		const actual = {
			course: buildCoursePayload(scraperOutput, facultyId),
			assessments: buildAssessmentRows(scraperOutput.assessment_methods ?? []),
			timetable: (scraperOutput.timetable ?? []).map(unit => ({
				lecturer: unit.lecturer,
				capacity: unit.capacity,
				note: unit.note,
				slots: (unit.slots ?? []).map(buildSlotShape)
			}))
		}
		expect(actual).toEqual(expected(file.replace('.scraper.json', '.db.json'), actual))
	})
})

describe('buildAssessmentRows', () => {
	const exam = { method: 'Zkouška', weight: '60.00 %' } as ScraperInSISCourseAssessmentMethod

	it('keeps the stored English name when the English page was not fetched', () => {
		expect(buildAssessmentRows([exam], new Map([['Zkouška', 'Final exam']]))).toEqual([{ method: 'Zkouška', method_en: 'Final exam', weight: 60 }])
	})

	it('prefers the scraped English name over the stored one', () => {
		expect(buildAssessmentRows([{ ...exam, method_en: 'Exam' }], new Map([['Zkouška', 'Final exam']]))[0].method_en).toBe('Exam')
	})
})

describe('periodScore', () => {
	it('orders course instances in time', () => {
		const ordered = [periodScore(null, null), periodScore(2025, 'LS'), periodScore(2026, 'ZS'), periodScore(2026, 'LS'), periodScore(2027, 'ZS')]
		expect([...ordered].sort((a, b) => a - b)).toEqual(ordered)
	})
})
