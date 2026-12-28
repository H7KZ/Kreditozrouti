import { expect, it } from 'vitest'
import { insisUrl, prerequisiteLabel } from './course'

it.each([
	['https://insis.vse.cz/katalog/syllabus.pl?predmet=1', true],
	['http://insis.vse.cz/katalog/syllabus.pl?predmet=1', false],
	['https://insis.vse.cz.example.test/', false],
	['https://insis.vse.cz@example.test/', false],
	['javascript:void 0', false],
	['', false],
	[null, false]
])('a course links only to InSIS: %s', (address, isLinked) => {
	expect(insisUrl(address)).toBe(isLinked ? address : undefined)
})

it.each([
	['all', ['4IT101', '4IT115'], 'prereqBlockedBy'],
	['any', ['4IT101', '4IT115'], 'prereqAnyOf'],
	['any', ['4IT101'], 'prereqBlockedBy'],
	['mixed', ['4IT101'], 'prereqMixed']
] as const)('says how prerequisites combine: %s of %o', (blocked_by_mode, idents, label) => {
	expect(prerequisiteLabel({ blocked_by_mode, blocked_by_course_idents: [...idents] })).toBe(label)
})
