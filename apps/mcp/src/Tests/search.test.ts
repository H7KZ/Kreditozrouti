import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connect } from '@mcp/Tests/support/connect'
import { course, MemoryCatalogue, unit, untimedUnit } from '@mcp/Tests/support/MemoryCatalogue'

const SEARCH = 'vse_search_courses'

const catalogue = new MemoryCatalogue([
	course(1, '1BP212', 'Bankovní produkty', { aims_of_the_course: 'účetnictví bank' }),
	course(2, '1FU111', 'Základy účetnictví'),
	course(3, '1FU995', 'Účetnictví I.', { faculty_id: null }),
	course(4, '4EK201', 'Matematické modelování', {
		units: [unit(41, 'lecture', ['monday', '09:15', '10:45']), unit(42, 'lecture', ['tuesday', '11:00', '12:30'])]
	}),
	course(5, '4DM205', 'Úvod do demografie', { mode_of_completion: 'credit', ects: 3, units: [unit(51, 'lecture', ['monday', '11:00', '12:30'])] }),
	course(6, '4DM301', 'Demografie firem', { mode_of_completion: null }),
	course(7, '4IT900', 'English course', { languages: 'english' }),
	course(8, '4EK201', 'Matematické modelování', { semester: 'ZS' }),
	course(9, '4IT777', 'Jen v zimě', { semester: 'ZS' })
])

describe('course search', () => {
	beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00'), toFake: ['Date'] }))
	afterEach(() => vi.useRealTimers())

	const codes = (answer: { courses: { ident: string }[] }) => answer.courses.map(each => each.ident)

	it('searches the semester students plan now and says which one that is', async () => {
		const { ask } = await connect(catalogue)
		const answer = await ask(SEARCH, { query: '4EK201' })
		expect(answer.courses.map((each: { id: number }) => each.id)).toEqual([4])
		expect(answer.semester).toContain('LS 2026/2027 (summer, February to June 2027)')

		const winter = await ask(SEARCH, { query: '4EK201', semester: 'ZS' })
		expect(winter.courses.map((each: { id: number }) => each.id)).toEqual([8])
		expect(winter.semester).toContain('NOT the semester students plan now')
	})

	it('puts courses with the words at the start of the title first', async () => {
		const { ask } = await connect(catalogue)
		expect(codes(await ask(SEARCH, { query: 'ucetnictvi' }))).toEqual(['1FU995', '1FU111', '1BP212'])
	})

	it('finds codes with spaces and several codes at once', async () => {
		const { ask } = await connect(catalogue)
		expect(codes(await ask(SEARCH, { query: '4ek 201' }))).toEqual(['4EK201'])
		expect(codes(await ask(SEARCH, { query: '4EK201 a 4DM205' }))).toEqual(['4EK201', '4DM205'])
	})

	it('never answers a query it cannot search for with the whole catalogue', async () => {
		const { ask, refusal } = await connect(catalogue)
		expect((await ask(SEARCH, { query: 'C++' })).total).toBe(0)
		expect(await refusal(SEARCH, { query: '+-*' })).toContain('no letters or digits')
	})

	it('understands languages as people write them and names the valid ones otherwise', async () => {
		const { ask, refusal } = await connect(catalogue)
		for (const language of ['EN', 'en-US', 'English', 'anglictina']) expect(codes(await ask(SEARCH, { language }))).toEqual(['4IT900'])
		expect((await ask(SEARCH, { language: 'CZ' })).total).toBe(6)
		expect(await refusal(SEARCH, { language: 'klingon' })).toContain('czech, english')
	})

	it('refuses a parameter it does not have instead of ignoring it', async () => {
		const { refusal } = await connect(catalogue)
		const text = await refusal(SEARCH, { weekday: 'tuesday' })
		expect(text).toContain('Unknown parameter: weekday')
		expect(text).toContain('time_from')
	})

	it('filters by day and time, and lists the matching class first', async () => {
		const { ask } = await connect(catalogue)
		const tuesday = await ask(SEARCH, { day: 'tuesday' })
		expect(codes(tuesday)).toEqual(['4EK201'])
		expect(tuesday.courses[0].times.lecture).toBe('tuesday 11:00-12:30 | monday 09:15-10:45')
		expect(codes(await ask(SEARCH, { day: 'monday', time_from: '11:00' }))).toEqual(['4DM205'])
		expect(codes(await ask(SEARCH, { time_to: '09:30' }))).toEqual(['4EK201'])
	})

	it('filters by completion and credits, and says how many courses have no stated completion', async () => {
		const { ask } = await connect(catalogue)
		const answer = await ask(SEARCH, { completion: 'credit', ects_max: 5 })
		expect(codes(answer)).toEqual(['4DM205'])
		expect(answer.notes.join()).toContain('1 more matching courses are left out')
		expect(codes(await ask(SEARCH, { ects_min: 1, ects_max: 3 }))).toEqual(['4DM205'])
	})

	it('says when a faculty filter hides courses without a faculty', async () => {
		const { ask } = await connect(catalogue)
		const answer = await ask(SEARCH, { query: 'účetnictví', faculty_id: 'fis' })
		expect(codes(answer)).toEqual(['1FU111', '1BP212'])
		expect(answer.notes.join()).toContain('1 more matching courses are left out, because they have no faculty')
	})

	it.each([
		['a day', { day: 'tuesday' }, 'has no times for them', 'without day to see'],
		['a time', { time_from: '08:00', time_to: '09:00' }, 'has no times for them', 'without time_from and time_to to see'],
		['a level', { level: 'bachelor' }, 'does not say for which level', 'without level to see'],
		['credits', { ects_min: 3, ects_max: 6 }, 'does not say how many credits', 'without ects_min and ects_max to see'],
		['a language', { language: 'cs' }, 'does not say in which language', 'without language to see']
	])('says when a filter for %s hides courses that lack the field', async (_name, filter, reason, advice) => {
		const complete = { units: [unit(61, 'lecture', ['tuesday', '08:15', '09:45'])], level: 'bakalářský', ects: 5, languages: 'czech' }
		const bare = { units: [untimedUnit(62, 'lecture')], level: null, ects: null, languages: null }
		const { ask } = await connect(new MemoryCatalogue([course(1, '4IT101', 'Úplný', complete), course(2, '4IT102', 'Holý', bare)]))
		const { total, notes } = await ask(SEARCH, filter)
		expect(total).toBe(1)
		expect(notes).toEqual([expect.stringMatching(`^1 more matching courses are left out, because our data ${reason}.*${advice} them\\.$`)])

		const { ask: askComplete } = await connect(new MemoryCatalogue([course(1, '4IT101', 'Úplný', complete)]))
		expect((await askComplete(SEARCH, filter)).notes).toEqual([])
	})

	it('counts courses that lack several of the filtered fields, but not those another filter rules out', async () => {
		const bare = { faculty_id: null, mode_of_completion: null, level: 'bakalářský' }
		const { ask } = await connect(
			new MemoryCatalogue([
				course(1, '4IT101', 'Úplný'),
				course(2, '4IT102', 'Bez dvou', bare),
				course(3, '4IT103', 'Bez zakončení', { mode_of_completion: null }),
				course(4, '4IT104', 'Bez dvou, magisterský', { ...bare, level: 'magisterský' })
			])
		)
		expect((await ask(SEARCH, { faculty_id: 'FIS', completion: 'exam', level: 'bachelor' })).notes).toEqual([
			'1 more matching courses are left out, because our data does not say how they are completed. Search with completion "not_stated" to see them.',
			'1 more matching courses are left out, because our data lacks at least two of the filtered fields for them. Search without completion and faculty_id to see them.'
		])
	})

	it('counts a class on a single date as a published time', async () => {
		const { ask } = await connect(new MemoryCatalogue([course(1, '4IT103', 'Blok', { units: [unit(63, 'lecture', ['03.03.2027', '08:15', '09:45'])] })]))
		expect((await ask(SEARCH, { day: 'monday' })).notes.join()).not.toContain('left out')
	})

	it('takes a part of a faculty name and lists the faculties for anything else', async () => {
		const { ask, refusal } = await connect(catalogue)
		expect((await ask(SEARCH, { faculty_id: 'informatiky' })).total).toBeGreaterThan(0)
		expect(await refusal(SEARCH, { faculty_id: 'XXX' })).toContain('FFU (Fakulta financí a účetnictví)')
	})

	it('says where a course is when it is not in the asked semester', async () => {
		const { ask } = await connect(catalogue)
		expect((await ask(SEARCH, { query: '4IT777' })).notes.join()).toContain('ZS 2026/2027 has matching courses (1)')
		expect((await ask(SEARCH, { academic_year: '2030/2031' })).notes.join()).toContain('no courses at all for LS 2030/2031')
	})

	it('answers with short records and pages through all of them', async () => {
		const { ask } = await connect(catalogue)
		const first = await ask(SEARCH, { limit: 3 })
		expect(first).toMatchObject({ total: 7, returned: 3, next_offset: 3 })
		expect(JSON.stringify(first)).not.toMatch(/Aims|Outcomes|Contents|Literature|unit_id/)
		expect(await ask(SEARCH, { limit: 3, offset: 6 })).toMatchObject({ returned: 1, next_offset: null })
	})
})
