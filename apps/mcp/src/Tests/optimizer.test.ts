import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connect } from '@mcp/Tests/support/connect'
import { course, MemoryCatalogue, unit, untimedUnit } from '@mcp/Tests/support/MemoryCatalogue'

const OPTIMIZE = 'vse_optimize_timetable'

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00'), toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

const catalogue = new MemoryCatalogue([
	course(1, '4DM205', 'Úvod do demografie', {
		ects: 6,
		units: [unit(11, 'lecture', ['wednesday', '16:15', '17:45']), unit(12, 'lecture', ['monday', '16:15', '17:45'])]
	}),
	course(2, '4IT101', 'Programování v Javě', {
		units: [unit(21, 'lecture', ['friday', '09:15', '10:45']), unit(22, 'exercise', ['friday', '11:00', '12:30'])]
	}),
	course(3, '1FP424', 'Finanční řízení koncernu', {
		units: [unit(31, 'lecture', ['monday', '14:30', '16:00'], ['friday', '09:15', '10:45'])]
	}),
	course(4, '4IT107', 'Blok', { units: [unit(41, 'exercise', ['17.02.2027', '09:15', '16:00'], ['18.02.2027', '09:15', '16:00'])] }),
	course(5, '11F251', 'Bez rozvrhu'),
	course(6, '4SA111', 'Zčásti', { units: [unit(61, 'lecture', ['tuesday', '09:15', '10:45']), untimedUnit(62, 'exercise')] }),
	course(7, '4EK201', 'Matematické modelování', { semester: 'ZS', units: [unit(71, 'lecture', ['tuesday', '09:15', '10:45'])] })
])

interface Row {
	course: string
	unit_id: number
	when: string[]
}
const units = (timetable: { classes: Row[] }) => timetable.classes.map(row => row.unit_id)

describe('timetable builder', () => {
	it('gives every class with all its times', async () => {
		const { ask } = await connect(catalogue)
		const { timetables, credits } = await ask(OPTIMIZE, { course_ids: ['1FP424', '4DM205'] })
		expect(credits).toBe(11)
		expect(timetables[0].classes.find((row: Row) => row.course === '1FP424')).toMatchObject({
			unit_id: 31,
			when: ['monday 14:30-16:00', 'friday 09:15-10:45'],
			capacity_total: 25
		})
	})

	it('names the courses that cannot be together and what helps', async () => {
		const { ask } = await connect(catalogue)
		const answer = await ask(OPTIMIZE, { course_ids: ['1FP424', '4IT101'] })
		expect(answer.timetables).toEqual([])
		expect(answer.answer).toContain('1FP424 + 4IT101')
		expect(answer.if_one_is_left_out.map((each: { left_out: string }) => each.left_out).sort()).toEqual(['1FP424', '4IT101'])
	})

	it('keeps a blocked day free, single dates included', async () => {
		const { ask } = await connect(catalogue)
		const constraints = { blackout_windows: [{ day: 'wednesday' }] }
		const { timetables } = await ask(OPTIMIZE, { course_ids: ['4DM205'], constraints })
		expect(timetables.map(units)).toEqual([[12]])

		const block = await ask(OPTIMIZE, { course_ids: ['4IT107'], constraints })
		expect(block.timetables).toEqual([])
		expect(block.answer).toContain('every exercise of 4IT107')
	})

	it('takes blocked times as HH:MM and refuses windows that block nothing', async () => {
		const { ask, refusal } = await connect(catalogue)
		const blocked = (window: object) => ({ course_ids: ['4DM205'], constraints: { blackout_windows: [window] } })
		expect((await ask(OPTIMIZE, blocked({ day: 'monday', time_from: '16:00', time_to: '24:00' }))).timetables.map(units)).toEqual([[11]])
		expect((await ask(OPTIMIZE, blocked({ day: 'monday', time_to: '16:15' }))).timetables).toHaveLength(2)
		expect(await refusal(OPTIMIZE, blocked({ day: 'monday', time_from: '15:00', time_to: '11:40' }))).toContain('time_from before time_to')
		expect(await refusal(OPTIMIZE, blocked({ time_from: '15:00' }))).toContain('day')
		expect(await refusal(OPTIMIZE, blocked({ day: 'monday', time_from: 900 }))).toContain('blackout_windows')
	})

	it('keeps a locked class', async () => {
		const { ask } = await connect(catalogue)
		for (const id of [11, 12]) {
			const { timetables } = await ask(OPTIMIZE, { course_ids: ['4DM205', '4IT101'], locked_unit_ids: [id] })
			expect(timetables.length).toBeGreaterThan(0)
			for (const timetable of timetables) expect(units(timetable)).toContain(id)
		}
	})

	it('refuses a lock it cannot keep', async () => {
		const { refusal } = await connect(catalogue)
		expect(await refusal(OPTIMIZE, { course_ids: ['4DM205'], locked_unit_ids: [21] })).toContain('does not belong to any course')
		expect(await refusal(OPTIMIZE, { course_ids: ['4DM205'], locked_unit_ids: [11, 12] })).toContain('lock only one')
		expect(await refusal(OPTIMIZE, { course_ids: ['4SA111'], locked_unit_ids: [62] })).toContain('no published time')
		const lockedInTried = { course_ids: ['4DM205'], mode: 'explore', explore_course_ids: ['4IT101'], locked_unit_ids: [22] }
		expect(await refusal(OPTIMIZE, lockedInTried)).toContain('does not belong to any course')
	})

	it('refuses wishes it does not have, at every level', async () => {
		const { refusal } = await connect(catalogue)
		expect(await refusal(OPTIMIZE, { course_ids: ['4DM205'], required_course_ids: [1] })).toContain('Unknown parameter: required_course_ids')
		const nested = { course_ids: ['4DM205'], constraints: { excluded_course_ids: [1] } }
		expect(await refusal(OPTIMIZE, nested)).toContain('Unknown parameter: excluded_course_ids')
	})

	it('names courses that are in no timetable', async () => {
		const { ask } = await connect(catalogue)
		const answer = await ask(OPTIMIZE, { course_ids: ['4DM205', '11F251', '4SA111'] })
		expect(answer.credits).toBe(6)
		expect(answer.notes.join(' ')).toMatch(/11F251 has no timetable in our data.*4SA111 has no published time for its exercise/)
		expect((await ask(OPTIMIZE, { course_ids: ['11F251'] })).answer).toContain('none of these courses has times')
	})

	it('says that the credits are the reason', async () => {
		const { ask } = await connect(catalogue)
		const { answer } = await ask(OPTIMIZE, { course_ids: ['4DM205'], constraints: { credit_min: 20 } })
		expect(answer).toContain('6 ECTS together, less than credit_min 20')
	})

	it('tries further courses and says which do not fit', async () => {
		const { ask, refusal } = await connect(catalogue)
		const explore = { course_ids: ['1FP424'], mode: 'explore', explore_course_ids: ['4DM205', '4IT101', '11F251', '9XX999'] }
		const answer = await ask(OPTIMIZE, explore)
		expect(answer.fits.map((each: { course: string }) => each.course)).toEqual(['4DM205'])
		expect(answer.does_not_fit).toMatchObject([{ course: '4IT101' }])
		expect(answer.notes.join(' ')).toMatch(/9XX999.*11F251/)
		expect(await refusal(OPTIMIZE, { course_ids: ['1FP424'], mode: 'explore' })).toContain('needs explore_course_ids')
	})

	it('refuses courses of two semesters, also between the basket and the tried courses', async () => {
		const { refusal } = await connect(catalogue)
		expect(await refusal(OPTIMIZE, { course_ids: [1, 7] })).toContain('different semesters')
		expect(await refusal(OPTIMIZE, { course_ids: [1], mode: 'explore', explore_course_ids: [7] })).toContain('different semesters')
	})
})
