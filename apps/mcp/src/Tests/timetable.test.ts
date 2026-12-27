import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { comparePairs } from '@mcp/Courses/Combining'
import { connect } from '@mcp/Tests/support/connect'
import { course, MemoryCatalogue, unit, untimedUnit } from '@mcp/Tests/support/MemoryCatalogue'

const CHECK = 'vse_check_timetable_conflicts'

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00'), toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

const demography = course(1, '4DM205', 'Úvod do demografie', {
	units: [unit(11, 'lecture', ['wednesday', '16:15', '17:45']), unit(12, 'lecture', ['monday', '16:15', '17:45'])]
})
const java = course(2, '4IT101', 'Programování v Javě', {
	units: [unit(21, 'lecture', ['wednesday', '09:15', '10:45']), unit(22, 'exercise', ['monday', '16:15', '17:45'])]
})
const concern = course(3, '1FP424', 'Finanční řízení koncernu', {
	units: [unit(31, 'lecture', ['monday', '14:30', '16:00'], ['wednesday', '09:15', '10:45'])]
})
const withoutTimes = course(4, '11F251', 'Bez rozvrhu')
const winter = course(5, '4EK201', 'Matematické modelování', { semester: 'ZS', units: [unit(51, 'lecture', ['wednesday', '09:15', '10:45'])] })
const all = [demography, java, concern, withoutTimes, winter]

describe('conflict check', () => {
	it('says that courses fit when other classes solve the overlap', async () => {
		const { ask } = await connect(new MemoryCatalogue(all))
		const answer = await ask(CHECK, { course_ids: ['4DM205', 2] })
		expect(answer).toMatchObject({ all_can_be_combined: true })
		expect(answer.checked.sort()).toEqual(['4DM205', '4IT101'])
		expect(answer.answer).toMatch(/^Yes, when the right classes are chosen/)
		const [pair] = answer.pairs_with_overlaps
		expect(pair.can_be_combined).toBe(true)
		expect(pair.overlaps).toHaveLength(1)
		expect(pair.overlaps[0]).toContainEqual({ course: '4DM205', kind: 'lecture', unit_id: 12, when: ['monday 16:15-17:45'] })
		expect(pair.overlaps[0]).toContainEqual({ course: '4IT101', kind: 'exercise', unit_id: 22, when: ['monday 16:15-17:45'] })
	})

	it('sees an overlap with any meeting of a class', async () => {
		const { ask } = await connect(new MemoryCatalogue(all))
		const answer = await ask(CHECK, { course_ids: ['1FP424', '4IT101'] })
		expect(answer).toMatchObject({ all_can_be_combined: false, pairs_with_overlaps: [{ can_be_combined: false }] })
		expect(answer.answer).toContain('1FP424 + 4IT101')
	})

	it('never calls a course it could not check free', async () => {
		const { ask } = await connect(new MemoryCatalogue(all))
		const answer = await ask(CHECK, { course_ids: ['4DM205', '11F251', 999999999] })
		expect(answer).toMatchObject({ all_can_be_combined: null, not_found: ['999999999'], without_timetable: ['11F251'] })
		expect(answer.answer).toMatch(/^Nothing was compared/)
		expect(answer.notes.join(' ')).toMatch(/999999999.*11F251 has no timetable in our data/)
	})

	it('names the part of a course that has no published time', async () => {
		const partly = course(6, '4SA111', 'Zčásti', { units: [unit(61, 'lecture', ['friday', '09:15', '10:45']), untimedUnit(62, 'exercise')] })
		const { ask } = await connect(new MemoryCatalogue([demography, partly]))
		expect((await ask(CHECK, { course_ids: ['4DM205', '4SA111'] })).notes.join()).toContain('No time is published for the exercise of 4SA111')
	})

	it('sees that three courses do not fit although every two of them do', async () => {
		const either = (id: number, ident: string) =>
			course(id, ident, ident, {
				units: [unit(id * 10, 'lecture', ['monday', '09:15', '10:45']), unit(id * 10 + 1, 'lecture', ['tuesday', '09:15', '10:45'])]
			})
		const { ask } = await connect(new MemoryCatalogue([either(1, '1AA101'), either(2, '1AA102'), either(3, '1AA103')]))
		const answer = await ask(CHECK, { course_ids: ['1AA101', '1AA102', '1AA103'] })
		expect(answer.all_can_be_combined).toBe(false)
		expect(answer.answer).toContain('not all of them at once')
	})

	it('knows that odd and even weeks do not meet', async () => {
		const exercise = (id: number, ident: string, weeks?: 'odd_week' | 'even_week') =>
			course(id, ident, ident, { units: [unit(id * 10, 'exercise', ['thursday', '11:00', '12:30', weeks])] })
		const { ask } = await connect(new MemoryCatalogue([exercise(1, '1AA101', 'odd_week'), exercise(2, '1AA102', 'even_week'), exercise(3, '1AA103')]))
		expect(await ask(CHECK, { course_ids: ['1AA101', '1AA102'] })).toMatchObject({ all_can_be_combined: true, pairs_with_overlaps: [] })
		expect((await ask(CHECK, { course_ids: ['1AA101', '1AA103'] })).all_can_be_combined).toBe(false)
	})

	it('does not see a conflict between winter and summer, and refuses to compare them', async () => {
		expect(comparePairs([java, winter])).toEqual({ overlapping: [], free: ['4IT101 + 4EK201'] })
		const { refusal } = await connect(new MemoryCatalogue(all))
		expect(await refusal(CHECK, { course_ids: [2, 5] })).toContain('4IT101 (LS 2026/2027), 4EK201 (ZS 2026/2027)')
	})

	it('says when only single dates overlap', async () => {
		const block = course(7, '4IT528', 'Blok', { units: [unit(71, 'lecture', ['03.03.2027', '08:00', '18:00'])] })
		const { ask } = await connect(new MemoryCatalogue([java, block]))
		const [pair] = (await ask(CHECK, { course_ids: ['4IT101', '4IT528'] })).pairs_with_overlaps
		expect(pair).toMatchObject({ can_be_combined: false })
		expect(pair.note).toContain('only on the single dates')
		expect(JSON.stringify(pair)).toContain('wednesday 08:00-18:00 on 2027-03-03')
	})

	it('puts a ban of InSIS before the answer about times', async () => {
		const excluded = course(8, '4DM201', 'Základy demografie', {
			concurrent_exclusion_idents: ['4DM205'],
			units: [unit(81, 'lecture', ['friday', '09:15', '10:45'])]
		})
		const { ask } = await connect(new MemoryCatalogue([demography, excluded]))
		const { answer } = await ask(CHECK, { course_ids: ['4DM201', '4DM205'] })
		expect(answer).toMatch(/^InSIS does not allow 4DM201 and 4DM205 in the same semester/)
	})

	it('does not call a pair free when there was no time to compare it', () => {
		expect(comparePairs([demography, withoutTimes], 0)).toMatchObject({ overlapping: [{ courses: ['4DM205', '11F251'], can_be_combined: null }], free: [] })
	})

	it('stays readable for many courses', async () => {
		const many = Array.from({ length: 20 }, (_, i) =>
			course(i + 1, `1AA${100 + i}`, 'A', {
				units: Array.from({ length: 8 }, (__, j) => unit(i * 100 + j + 1, 'lecture', ['monday', '09:15', '10:45'], ['tuesday', '09:15', '10:45']))
			})
		)
		const { client } = await connect(new MemoryCatalogue(many))
		const result = await client.callTool({ name: CHECK, arguments: { course_ids: many.map(each => each.id) } })
		expect(JSON.stringify(result).length).toBeLessThan(40_000)
	})
})
