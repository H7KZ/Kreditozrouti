import { expect, it } from 'vitest'
import { redactUrl } from './analytics'

it.each([
	['https://kreditozrouti.cz/s/abc123?x=1#y', 'https://kreditozrouti.cz/s/[id]'],
	['https://kreditozrouti.cz/S/abc123', 'https://kreditozrouti.cz/s/[id]'],
	['/s/abc123', '/s/[id]'],
	['/S/abc123/', '/s/[id]/'],
	['https://kreditozrouti.cz/courses?search=x', 'https://kreditozrouti.cz/courses']
])('sends no id of a shared timetable: %s', (url, sent) => {
	expect(redactUrl(url)).toBe(sent)
})
