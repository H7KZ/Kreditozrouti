import type { MCPCourse } from '@kreditozrouti/types'
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connect } from '@mcp/Tests/support/connect'
import { course, MemoryCatalogue, unit, untimedUnit } from '@mcp/Tests/support/MemoryCatalogue'
import { toMcpJson } from '@mcp/tools'

const GET = 'vse_get_course'

const catalogue = new MemoryCatalogue([
	course(221330, '4EK201', 'Matematické modelování', { semester: 'ZS' }),
	course(1221330, '4EK201', 'Matematické modelování', {
		units: [
			unit(11, 'lecture', ['wednesday', '16:15', '17:45', 'odd_week']),
			unit(12, 'exercise', ['17.02.2027', '16:15', '19:30'], ['03.03.2027', '16:15', '19:30']),
			untimedUnit(13, 'exercise')
		]
	}),
	course(3, '4IT777', 'Jen v zimě', { semester: 'ZS' })
])

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00'), toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

describe('course detail', () => {
	it('takes a code, a code in another semester, or an id', async () => {
		const { ask } = await connect(catalogue)
		expect((await ask(GET, { ident: '4ek 201' })).id).toBe(1221330)
		expect((await ask(GET, { id: '4EK201' })).id).toBe(1221330)
		expect((await ask(GET, { ident: '4EK201', semester: 'ZS' })).id).toBe(221330)
		expect((await ask(GET, { id: 221330 })).semester).toContain('ZS 2026/2027')
	})

	it('says what to do about a course that is not there', async () => {
		const { refusal } = await connect(catalogue)
		expect(await refusal(GET, { id: 999999999 })).toContain('vse_search_courses')
		expect(await refusal(GET, { ident: '4IT777' })).toContain('only in ZS 2026/2027')
		expect(await refusal(GET, {})).toContain('4EK201')
	})

	it('gives times, dates and days ready to read', async () => {
		const { ask } = await connect(catalogue)
		const { classes } = await ask(GET, { ident: '4EK201' })
		expect(classes[0]).toMatchObject({ unit_id: 11, kind: 'lecture', meetings: [{ day: 'wednesday', time: '16:15-17:45', weeks: 'odd weeks only' }] })
		expect(classes[1].meetings).toEqual([{ day: 'wednesday', time: '16:15-19:30', dates: ['2027-02-17', '2027-03-03'], room: 'NB 169' }])
		expect(classes[2].meetings).toBe('time not published')
	})

	it('says when InSIS lists exceptions to the times of a class', async () => {
		const units = [{ ...unit(1, 'lecture', ['monday', '09:15', '10:45']), has_exceptions: true }, unit(2, 'exercise', ['friday', '09:15', '10:45'])]
		const { ask } = await connect(new MemoryCatalogue([course(1, '4EK201', 'A', { units })]))
		const { classes } = await ask(GET, { ident: '4EK201' })
		expect(classes[0].exceptions).toContain('InSIS')
		expect(classes[1]).not.toHaveProperty('exceptions')
	})

	it('calls the capacity a capacity and says how old the data is and where to check it', async () => {
		const { ask } = await connect(catalogue)
		const answer = await ask(GET, { ident: '4EK201' })
		expect(answer.classes[0]).toMatchObject({ capacity_total: 25 })
		expect(answer.classes[0]).not.toHaveProperty('capacity')
		expect(answer.capacity_note).toContain('Free seats are not in this data')
		expect(answer).toMatchObject({ data_from: '2026-12-20', insis_url: 'https://insis.vse.cz/katalog/syllabus.pl?predmet=1221330' })
	})

	it('names each level of a course that is for several', async () => {
		const level = 'bakalářský: 2; magisterský navazující'
		const { ask } = await connect(new MemoryCatalogue([course(1, '4DM205', 'A', { level })]))
		expect((await ask(GET, { ident: '4DM205' })).level).toEqual(['bachelor', 'master'])
		expect((await ask('vse_search_courses', { query: '4DM205', level: 'master' })).courses[0].level).toEqual(['bachelor', 'master'])
	})

	it('links only to InSIS', async () => {
		const { ask } = await connect(new MemoryCatalogue([course(1, '4EK201', 'A', { url: 'https://insis.vse.cz.example.com/' })]))
		expect(await ask(GET, { ident: '4EK201' })).not.toHaveProperty('insis_url')
	})

	it('leaves the long texts out until they are asked for', async () => {
		const { ask } = await connect(catalogue)
		expect(await ask(GET, { ident: '4EK201' })).not.toHaveProperty('contents')
		expect(await ask(GET, { ident: '4EK201', include_syllabus: true })).toMatchObject({ contents: 'Contents', literature_required: 'Literature' })
	})

	it('never passes on the name of a teacher', async () => {
		const { client } = await connect(catalogue)
		const answers = await Promise.all([
			client.callTool({ name: GET, arguments: { ident: '4EK201', include_syllabus: true } }),
			client.callTool({ name: 'vse_search_courses', arguments: {} }),
			client.callTool({ name: 'vse_check_timetable_conflicts', arguments: { course_ids: ['4EK201'] } }),
			client.callTool({ name: 'vse_optimize_timetable', arguments: { course_ids: ['4EK201'] } }),
			client.readResource({ uri: 'vse://course/4EK201' })
		])
		expect(JSON.stringify(answers)).not.toMatch(/lecturer|Nováková/)
		expect(toMcpJson({ units: [{ id: 1, lecturer: 'Jana Nováková' }] })).toBe('{"units":[{"id":1}]}')
	})
})

describe('enrolment conditions', () => {
	const conditionsOf = async (fields: Partial<MCPCourse>) => {
		const { ask } = await connect(new MemoryCatalogue([course(1, '4EK301', 'A', fields)]))
		return (await ask(GET, { ident: '4EK301' })).conditions.join(' ')
	}
	const required = ['4EK101', '4MM103']

	it('tells all, any and mixed requirements apart', async () => {
		expect(await conditionsOf({ blocked_by_course_idents: required, blocked_by_mode: 'all' })).toBe('4EK101 and 4MM103 must be completed first.')
		expect(await conditionsOf({ blocked_by_course_idents: required, blocked_by_mode: 'any' })).toBe(
			'At least one of 4EK101 or 4MM103 must be completed first.'
		)
		expect(await conditionsOf({ blocked_by_course_idents: ['4EK101'], blocked_by_mode: 'mixed' })).toContain('or other conditions')
	})

	it('names courses that exclude this one', async () => {
		const text = await conditionsOf({ excluded_after_course_idents: ['1MT401'], concurrent_exclusion_idents: ['1MT402'] })
		expect(text).toBe('Cannot be taken after completing 1MT401. Cannot be taken in the same semester as 1MT402.')
	})
})

describe('errors', () => {
	it('does not show an internal error', async () => {
		const broken = new MemoryCatalogue([])
		broken.findCourseIds = () => Promise.reject(new Error('connect ECONNREFUSED 10.0.0.7:3306'))
		const { refusal } = await connect(broken)
		const text = await refusal('vse_search_courses', {})
		expect(text).toContain('not available right now')
		expect(text).not.toContain('10.0.0.7')
	})

	it('answers an unknown course or faculty resource with an error', async () => {
		const { client } = await connect(catalogue)
		await expect(client.readResource({ uri: 'vse://course/1' })).rejects.toThrow('vse_search_courses')
		await expect(client.readResource({ uri: 'vse://study-plans/XXX' })).rejects.toThrow('FIS (Fakulta informatiky a statistiky)')
	})

	it.each(['vse://course/%', 'vse://study-plans/%E0%A4%A'])('answers the address %s, which nobody can decode, as a mistake in the question', async uri => {
		const { client } = await connect(catalogue)
		await expect(client.readResource({ uri })).rejects.toMatchObject({ code: ErrorCode.InvalidParams, message: expect.stringContaining('cannot be read') })
	})
})
