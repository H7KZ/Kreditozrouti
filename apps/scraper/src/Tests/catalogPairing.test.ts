import { describe, expect, it } from 'vitest'
import { pairFacultiesWithPeriods } from '@scraper/Jobs/ScraperRequestInSISCatalogJob'

const faculty = (identifier: string | undefined, id: number) => ({ id, identifier, name: `faculty ${id}` })
const period = (identifier: string | undefined, id: number) => ({ id, identifier, yearId: 1, semester: 'LS', year: 2026 })

describe('pairFacultiesWithPeriods', () => {
	it('searches every period only under the faculty that owns it', () => {
		const pairs = pairFacultiesWithPeriods([faculty('I10', 10), faculty('I30', 30)], [period('I10_1', 1), period('I10_2', 2), period('I30_3', 3)])
		expect(pairs.map(p => [p.faculty.id, p.period.id])).toEqual([
			[10, 1],
			[10, 2],
			[30, 3]
		])
	})

	it('does not match a faculty whose identifier is only a prefix', () => {
		expect(pairFacultiesWithPeriods([faculty('I1', 1)], [period('I10_1', 1)])).toEqual([])
	})

	it('skips options without an identifier', () => {
		expect(pairFacultiesWithPeriods([faculty(undefined, 1)], [period(undefined, 1)])).toEqual([])
	})
})
