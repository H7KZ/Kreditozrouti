import { parsePrerequisites, requiredCourseGroups } from '@kreditozrouti/core/domain'
import { describe, expect, it } from 'vitest'

describe('parsePrerequisites', () => {
	it('returns all nulls for null inputs', () => {
		expect(parsePrerequisites(null, null)).toEqual({
			blocked_by_course_idents: null,
			blocked_by_mode: null,
			excluded_after_course_idents: null,
			concurrent_exclusion_idents: null,
			recommended_before_course_idents: null
		})
	})

	it('returns all nulls when text has no course codes', () => {
		expect(parsePrerequisites('studovat po absolvování programu ekonomie', null)).toEqual({
			blocked_by_course_idents: null,
			blocked_by_mode: null,
			excluded_after_course_idents: null,
			concurrent_exclusion_idents: null,
			recommended_before_course_idents: null
		})
	})

	it('extracts blocked_by from "studovat po absolvování"', () => {
		const result = parsePrerequisites('studovat po absolvování 4EK201', null)
		expect(result.blocked_by_course_idents).toEqual(['4EK201'])
		expect(result.excluded_after_course_idents).toBeNull()
		expect(result.concurrent_exclusion_idents).toBeNull()
	})

	it('extracts excluded_after from "nelze studovat po absolvování"', () => {
		const result = parsePrerequisites('nelze studovat po absolvování 4EK201 a 4EK202', null)
		expect(result.excluded_after_course_idents).toEqual(['4EK201', '4EK202'])
		expect(result.blocked_by_course_idents).toBeNull()
	})

	it('does not assign excluded_after codes to blocked_by (overlap guard)', () => {
		// "nelze studovat po absolvování" contains "studovat po absolvování" as substring.
		// The combined regex must not double-assign.
		const result = parsePrerequisites('nelze studovat po absolvování 4IT405', null)
		expect(result.excluded_after_course_idents).toEqual(['4IT405'])
		expect(result.blocked_by_course_idents).toBeNull()
	})

	it('handles diacritics variant "absolvovaní"', () => {
		const result = parsePrerequisites('studovat po absolvovaní 2MO422', null)
		expect(result.blocked_by_course_idents).toEqual(['2MO422'])
	})

	it('extracts concurrent from "nelze studovat současně s"', () => {
		const result = parsePrerequisites('nelze studovat současně s 2MO422', null)
		expect(result.concurrent_exclusion_idents).toEqual(['2MO422'])
		expect(result.blocked_by_course_idents).toBeNull()
	})

	it('handles "nelze studovat soucasne s" without diacritics', () => {
		const result = parsePrerequisites('nelze studovat soucasne s 3MI604', null)
		expect(result.concurrent_exclusion_idents).toEqual(['3MI604'])
	})

	it('handles multiple clauses in one text', () => {
		const text = 'studovat po absolvování 4EK201 a nelze studovat po absolvování 4EK300'
		const result = parsePrerequisites(text, null)
		expect(result.blocked_by_course_idents).toEqual(['4EK201'])
		expect(result.excluded_after_course_idents).toEqual(['4EK300'])
	})

	it('handles all three clause types in one text', () => {
		const text = 'studovat po absolvování 4EK201 a nelze studovat po absolvování 4EK300 a nelze studovat současně s 4ST301'
		const result = parsePrerequisites(text, null)
		expect(result.blocked_by_course_idents).toEqual(['4EK201'])
		expect(result.excluded_after_course_idents).toEqual(['4EK300'])
		expect(result.concurrent_exclusion_idents).toEqual(['4ST301'])
	})

	it('deduplicates codes within a clause', () => {
		const result = parsePrerequisites('studovat po absolvování 4EK201 nebo 4EK201', null)
		expect(result.blocked_by_course_idents).toEqual(['4EK201'])
	})

	it('normalises space in code "2AJ 342" to "2AJ342"', () => {
		const result = parsePrerequisites('studovat po absolvování 2AJ 342', null)
		expect(result.blocked_by_course_idents).toEqual(['2AJ342'])
	})

	it('extracts recommended_before from recommended_programmes', () => {
		const result = parsePrerequisites(null, '4EK201 Makroekonomie I nebo 4EK202 Mikroekonomie I')
		expect(result.recommended_before_course_idents).toEqual(['4EK201', '4EK202'])
	})

	it('reads codes without a digit', () => {
		expect(parsePrerequisites('nelze studovat současně s TVSBAD a nelze studovat současně s TVSL53', null).concurrent_exclusion_idents).toEqual([
			'TVSBAD',
			'TVSL53'
		])
		expect(parsePrerequisites('nelze studovat po absolvování NOW()', null).excluded_after_course_idents).toBeNull()
	})

	it('gives up on a text with thousands of brackets instead of failing', () => {
		const text = `${'('.repeat(5000)}studovat po absolvování 1AA101${')'.repeat(5000)}`
		expect(requiredCourseGroups(text)).toEqual([])
	})

	it('does not read a number as a course code', () => {
		expect(parsePrerequisites('studovat po absolvování 120 kreditů', '2026 je první rok')).toMatchObject({
			blocked_by_course_idents: null,
			recommended_before_course_idents: null
		})
	})

	it('returns null recommended_before when programmes has no course codes', () => {
		const result = parsePrerequisites(null, 'Vhodné pro všechny studijní programy')
		expect(result.recommended_before_course_idents).toBeNull()
	})

	it('handles both prerequisites and recommended_programmes together', () => {
		const result = parsePrerequisites('studovat po absolvování 4EK201', '4EK202 Mikroekonomie')
		expect(result.blocked_by_course_idents).toEqual(['4EK201'])
		expect(result.recommended_before_course_idents).toEqual(['4EK202'])
	})

	it('reads "nelze" before a bracket as a ban on everything inside it', () => {
		const text =
			'nelze (studovat po absolvování 1MT404 nebo studovat současně s 1MT404 nebo studovat po absolvování 1MT405 nebo studovat současně s 1MT405)'
		const result = parsePrerequisites(text, null)
		expect(result.blocked_by_course_idents).toBeNull()
		expect(result.excluded_after_course_idents).toEqual(['1MT404', '1MT405'])
		expect(result.concurrent_exclusion_idents).toEqual(['1MT404', '1MT405'])
		expect(requiredCourseGroups(text)).toEqual([])
	})

	it('ends the ban with its bracket', () => {
		const text =
			'nelze (studovat po absolvování 3BE100 nebo studovat současně s 3BE100) a (studovat po absolvování 55F750 nebo studovat po absolvování 3BE200)'
		const result = parsePrerequisites(text, null)
		expect(result.excluded_after_course_idents).toEqual(['3BE100'])
		expect(result.blocked_by_course_idents).toEqual(['55F750', '3BE200'])
		expect(requiredCourseGroups(text)).toEqual([['55F750', '3BE200']])
	})

	it.each([
		['one course', 'studovat po absolvování 4EK201', [['4EK201']]],
		['both courses', 'studovat po absolvování 4EK201 a studovat po absolvování 4EK202', [['4EK201'], ['4EK202']]],
		['either course', 'studovat po absolvování 1VF324 nebo studovat po absolvování 1VF224', [['1VF324', '1VF224']]],
		[
			'"a" before "nebo"',
			'studovat po absolvování 4IZ101 a studovat po absolvování 4IZ102 nebo studovat po absolvování 4IZ103',
			[
				['4IZ101', '4IZ103'],
				['4IZ102', '4IZ103']
			]
		],
		[
			'nested brackets',
			'((studovat po absolvování 1AA101 nebo studovat po absolvování 1AA102) a studovat po absolvování 1AA103) nebo studovat po absolvování 1AA104',
			[
				['1AA101', '1AA102', '1AA104'],
				['1AA103', '1AA104']
			]
		],
		[
			'a required course next to a ban',
			'(studovat po absolvování 2AJ212 nebo studovat po absolvování 2AJ222) a nelze studovat po absolvování 2AJ330',
			[['2AJ212', '2AJ222']]
		],
		['another faculty in front of the code', 'studovat po absolvování FIS:4ST201', [['4ST201']]]
	])('says which courses are enough: %s', (_name, text, groups) => {
		expect(requiredCourseGroups(text)).toEqual(groups)
	})

	it.each([
		['the course may be taken at the same time', 'studovat po absolvování 1FU212 nebo studovat současně s 1FU212'],
		['a faculty is enough', 'studovat na fakultě OZS nebo studovat po absolvování 3BE225'],
		['other faculties are free', 'studovat po absolvování 2NJ213 nebo nelze studovat na fakultě FMV'],
		['a program is enough', 'studentem studijního programu B-IB International Business nebo studovat po absolvování 2SE221'],
		['the code cannot be read', 'studovat po absolvování ??? nebo studovat po absolvování 2SE221']
	])('requires no course when %s', (_name, text) => {
		expect(requiredCourseGroups(text)).toEqual([])
	})

	it('keeps a requirement that stands next to one it cannot check', () => {
		const text = '(studovat po absolvování 3MA101 nebo studovat současně s 3MA101) a studovat po absolvování 3MA102'
		expect(requiredCourseGroups(text)).toEqual([['3MA102']])
	})

	it('survives brackets in course names and brackets that do not match', () => {
		expect(parsePrerequisites('nelze (studovat po absolvování 1AA101 Finance (v angličtině) nebo studovat po absolvování 1AA102)', null)).toMatchObject({
			blocked_by_course_idents: null,
			excluded_after_course_idents: ['1AA101', '1AA102']
		})
		expect(parsePrerequisites('nelze (studovat po absolvování 1AA101', null).excluded_after_course_idents).toEqual(['1AA101'])
		expect(requiredCourseGroups('studovat po absolvování 1AA101)) a studovat po absolvování 1AA102')).toEqual([['1AA101'], ['1AA102']])
	})

	it('turns everything in the bracket after "nelze" around', () => {
		expect(parsePrerequisites('nelze (studovat po absolvování 5EN205 nebo studovat současně s 5EN205)', null)).toMatchObject({
			blocked_by_course_idents: null,
			excluded_after_course_idents: ['5EN205'],
			concurrent_exclusion_idents: ['5EN205']
		})
	})

	it('does not carry "nelze" past its own clause', () => {
		const result = parsePrerequisites('nelze studentem studijního programu B-FI Finance nebo studovat po absolvování 4EK201', null)
		expect(result.blocked_by_course_idents).toEqual(['4EK201'])
		expect(result.excluded_after_course_idents).toBeNull()
	})

	it('names no course as excluded when it has to be studied alongside', () => {
		expect(parsePrerequisites('studovat současně s 4EK201', null).concurrent_exclusion_idents).toBeNull()
	})

	it.each([
		['studovat po absolvování 4EK201 a studovat po absolvování 4EK202', 'all'],
		['studovat po absolvování 4EK201 nebo studovat po absolvování 4EK202', 'any'],
		['studovat po absolvování 4EK201, 4EK202 nebo 4EK203', 'any'],
		['studovat po absolvování 4EK201 a (studovat po absolvování 4EK202 nebo studovat po absolvování 4EK203)', 'mixed'],
		['studovat po absolvování 4EK201 nebo nelze studovat současně s 4EK202', 'mixed'],
		['studovat po absolvování 3BE322 nebo studovat na fakultě OZS', 'mixed'],
		['studovat na fakultě OZS nebo studovat po absolvování 3BE322', 'mixed'],
		['studovat po absolvování 1FU211 nebo studovat současně s 1FU211', 'mixed'],
		['(studovat po absolvování 1FU211 nebo studovat současně s 1FU211) a studovat po absolvování 1FU212', 'mixed'],
		['studovat po absolvování 4EK201', 'all'],
		['studovat po absolvování 4EK201 a nelze (studovat po absolvování 4EK202 nebo studovat současně s 4EK202)', 'all'],
		['studovat po absolvování 4EK201 a nelze studovat po absolvování 4EK202 nebo 4EK203', 'all']
	])('says how the required courses combine: %s', (text, mode) => {
		expect(parsePrerequisites(text, null).blocked_by_mode).toBe(mode)
	})

	it('knows codes with a two-digit department and with one letter', () => {
		expect(parsePrerequisites('studovat po absolvování 11F201 a studovat po absolvování 22F301', null).blocked_by_course_idents).toEqual([
			'11F201',
			'22F301'
		])
	})
})
