import { describe, expect, it, vi } from 'vitest'

vi.mock('@api/clients', () => ({}))
vi.mock('@api/Services/ResponseCacheService', () => ({}))

const { newestCourseIds } = await import('../Jobs/ScraperResponseInSISStudyPlanJob')

describe('newestCourseIds', () => {
	it('takes the newest semester of each course, whatever order the rows come in', () => {
		const rows = [
			{ id: 3, ident: '4IT101', year: 2026, semester: 'LS' },
			{ id: 4, ident: '4IT101', year: 2026, semester: 'ZS' },
			{ id: 1, ident: '4IT101', year: 2025, semester: 'LS' },
			{ id: 2, ident: '4ST101', year: null, semester: null }
		]
		const expected = new Map([
			['4IT101', 3],
			['4ST101', 2]
		])

		expect(newestCourseIds(rows)).toEqual(expected)
		expect(newestCourseIds([...rows].reverse())).toEqual(expected)
	})
})
