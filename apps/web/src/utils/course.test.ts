import { expect, it } from 'vitest'
import { insisUrl } from './course'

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
