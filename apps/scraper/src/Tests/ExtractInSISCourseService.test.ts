import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import ExtractInSISCourseService from '@scraper/Services/ExtractInSISCourseService'
import { makeFixtureLoaders } from './helpers'

const dir = path.join(import.meta.dirname, '../../../../fixtures/courses')
const { load, expected } = makeFixtureLoaders(dir)

describe('ExtractInSISCourseService', () => {
	describe('extract', () => {
		const fixtures = readdirSync(dir).filter(f => /^course-.+\.html$/.test(f) && !f.endsWith('-en.html'))

		if (fixtures.length === 0) {
			it('no fixtures yet', () => {
				/* skipped until HTML fixtures are added */
			})
		} else {
			it.each(fixtures)('%s', file => {
				const actual = ExtractInSISCourseService.extract(load(file), '')
				expect(actual).toEqual(expected(file.replace('.html', '.scraper.json'), actual))
			})
		}
	})

	describe('timetable section', () => {
		it('is empty when InSIS says nothing is scheduled', () => {
			expect(ExtractInSISCourseService.extract(load('course-3MA514.html'), '').timetable).toEqual([])
		})

		it('is null when the section is missing, so stored units are not read as cancelled', () => {
			const html = load('course-4ME401.html').replace('Periodické rozvrhové akce', 'Rozvrh')
			expect(ExtractInSISCourseService.extract(html, '').timetable).toBeNull()
		})
	})

	it('knows which classes InSIS lists exceptions for', () => {
		const withExceptions = (file: string) => ExtractInSISCourseService.extract(load(file), '').timetable?.map(unit => unit.has_exceptions)
		expect(withExceptions('course-1MT465.html')).toEqual([true])
		expect(withExceptions('course-1MT494.html')).toEqual([true])
		expect(withExceptions('course-4ME485.html')).toEqual([true, false])
		expect(withExceptions('course-4ME401.html')).toEqual([false, false])
	})

	describe('a page with another layout', () => {
		const page = load('course-4ME401.html')
		const timetable = (html: string) => ExtractInSISCourseService.extract(html, '').timetable
		/** Changes only the timetable, whose cells look like those of every other table. */
		const inTimetable = (change: (table: string) => string) => {
			const start = page.indexOf('Periodické rozvrhové akce')
			const end = page.indexOf('</table>', start)
			return page.slice(0, start) + change(page.slice(start, end)) + page.slice(end)
		}
		const withoutLastColumns = (table: string, count: number) =>
			table.replace(new RegExp(`(?:<t([hd])[^>]*>(?:(?!</t).)*</t\\1>){${count}}</tr>`, 'gs'), '</tr>')

		it('reads the timetable of the page as it is', () => {
			expect(timetable(inTimetable(table => table))).toHaveLength(2)
		})

		it.each<[string, (table: string) => string]>([
			['fewer columns', table => withoutLastColumns(table, 3)],
			['one column fewer', table => withoutLastColumns(table, 1)],
			['two columns swapped', table => table.replace('>Vyučující<', '>#<').replace('>Kapacita<', '>Vyučující<').replace('>#<', '>Kapacita<')],
			['a renamed column', table => table.replace('>Místnost<', '>Učebna<')],
			['fewer cells than columns', table => table.replace(/<td[^>]*>(?:(?!<td).)*<\/td><\/tr>/s, '</tr>')],
			['no rows', table => table.replace(/<tbody.*/s, '<tbody></tbody>')],
			['times with another dash', table => table.replace(/(\d:\d\d)-(\d)/g, '$1\u2013$2')],
			['times with dots', table => table.replace(/(\d\d):(\d\d)-(\d\d):(\d\d)/g, '$1.$2-$3.$4')],
			['a time that is none', table => table.replace(/\d\d:\d\d-/, '29:75-')],
			['only the start of a class', table => table.replace(/(\d\d:\d\d)-\d\d:\d\d/, '$1')],
			['short names of days', table => table.replaceAll(/(<td[^>]*>\p{Lu}\p{Ll}{2})\p{Ll}+(<br)/gu, '$1$2')]
		])('has no timetable that can be read when it has %s', (_name, change) => {
			const html = inTimetable(change)
			expect(html).not.toBe(page)
			expect(timetable(html)).toBeNull()
		})

		it.each(['', '-', '??', '???'])('keeps a class whose day and time InSIS gives as "%s"', unknown => {
			const html = inTimetable(table => table.replace(/>\p{L}+(<br ?\/><\/td><td[^>]*>)\d\d:\d\d-\d\d:\d\d/u, `>${unknown || '-'}$1${unknown}`))
			expect(html).not.toBe(page)
			const units = timetable(html)
			expect(units).toHaveLength(2)
			expect(units?.[0].slots?.[0]).toMatchObject({ time_from: null, time_to: null, date: null })
		})

		it('is missing no label on any saved page', () => {
			const saved = readdirSync(dir).filter(f => /^course-.+\.html$/.test(f) && !f.endsWith('-en.html'))
			expect(saved.length).toBeGreaterThan(30)
			for (const file of saved) {
				expect(ExtractInSISCourseService.missingLabels(load(file)), file).toEqual([])
			}
		})

		it('names the labels it lacks', () => {
			const html = page.replace('Forma ukončení:', 'Zakončení:').replace('Počet přidělených ECTS kreditů:', 'Kredity:')
			expect(ExtractInSISCourseService.missingLabels(html)).toEqual(['Počet přidělených ECTS kreditů:', 'Forma ukončení:'])
		})
	})

	describe('a text nobody filled in', () => {
		it.each(['course-ON_TON.html', 'course-3DB902.html', 'course-OP_ZC.html'])('is empty on %s', file => {
			const html = load(file)
			expect(html).toContain('obsah této položky nebyl definován')
			expect(JSON.stringify(ExtractInSISCourseService.extract(html, ''))).not.toContain('nebyl definován')
		})

		it('is empty on an English page', () => {
			const html = load('course-4SA260-en.html').replace(
				/(Learning outcomes and competences:.*?<\/tr>\s*<tr[^>]*>\s*<td[^>]*>).*?<\/td>/s,
				'$1<i>-- item not defined --</i></td>'
			)
			expect(html).toContain('item not defined')
			expect(ExtractInSISCourseService.extractEnglishFields(html)).toMatchObject({
				learning_outcomes_en: null,
				course_contents_en: expect.any(String) as string
			})
		})
	})

	describe('people', () => {
		const people = (file: string) => {
			const { lecturers, guarantors, lecturer_refs } = ExtractInSISCourseService.extract(load(file), '')
			return { lecturers: lecturers?.split('|') ?? [], guarantors: guarantors?.split('|') ?? [], roles: lecturer_refs?.map(({ role }) => role) }
		}

		it('names a guarantor who also teaches as both', () => {
			const { lecturers, guarantors, roles } = people('course-1BP403.html')
			expect(guarantors).toHaveLength(1)
			expect(lecturers).toEqual(guarantors)
			expect(roles).toEqual(['guarantor'])
		})

		it('does not name a guarantor who only guarantees as a lecturer', () => {
			const { lecturers, guarantors, roles } = people('course-1MT465.html')
			expect([lecturers.length, guarantors.length]).toEqual([1, 1])
			expect(lecturers).not.toEqual(guarantors)
			expect(roles).toEqual(['guarantor', 'lecturer'])
		})
	})

	describe('literature', () => {
		const books = (markdown: string | null) => markdown?.split(/\n\s*\n/).filter(line => line.trim()) ?? []

		it('has every required and every recommended book', () => {
			const course = ExtractInSISCourseService.extract(load('course-1BP403.html'), '')
			expect(books(course.literature_required).map(book => book.split(/[ ,]/)[0])).toEqual(['DVOŘÁK', 'DVOŘÁK', 'MACDONALD'])
			expect(books(course.literature_recommended)).toHaveLength(4)
		})

		it('has required books only, without their heading, when nothing is recommended', () => {
			const course = ExtractInSISCourseService.extract(load('course-3BE316.html'), '')
			expect(course.literature_required).toMatch(/^DRURY/)
			expect(course.literature_recommended).toBeNull()
		})

		it('has recommended books only when nothing is required', () => {
			const course = ExtractInSISCourseService.extract(load('course-ON_TON.html'), '')
			expect(course.literature_required).toBeNull()
			expect(books(course.literature_recommended)).toHaveLength(2)
		})

		it('is read the same way from the English page', () => {
			const course = ExtractInSISCourseService.extractEnglishFields(load('course-4SA260-en.html'))
			expect(books(course.literature_required_en)).toEqual([expect.stringMatching(/^Eco, U\./)])
			expect(books(course.literature_recommended_en)).toEqual([expect.stringMatching(/^Kastens/), expect.stringMatching(/^Bui/)])
		})

		it('keeps a book whose title has the word of a heading', () => {
			const html = load('course-1BP403.html').replace('Deriváty. ', 'Doporučená: Deriváty. ')
			const course = ExtractInSISCourseService.extract(html, '')
			expect(books(course.literature_required)).toHaveLength(3)
			expect(books(course.literature_recommended)).toHaveLength(4)
		})
	})

	describe('assessment section', () => {
		it('is empty when InSIS lists only the total', () => {
			expect(ExtractInSISCourseService.extract(load('course-ON_TON.html'), '').assessment_methods).toEqual([])
		})

		it('is null when the section is missing, so stored methods are not read as removed', () => {
			const html = load('course-4ME401.html').replace('hodnocení: </span>', 'jiné: </span>')
			expect(ExtractInSISCourseService.extract(html, '').assessment_methods).toBeNull()
		})
	})

	it('does not report methods it cannot read as removed', () => {
		const page = load('course-ON_TON.html')
		const totalRow = page.lastIndexOf('<tr', page.lastIndexOf('Celkem'))
		const html = `${page.slice(0, totalRow)}<tr><td>Test</td><td></td></tr>${page.slice(totalRow)}`
		expect(ExtractInSISCourseService.extract(html, '').assessment_methods).toBeNull()
	})

	describe('extractIdFromUrl', () => {
		it('returns the numeric predmet param value from a valid URL', () => {
			expect(ExtractInSISCourseService.extractIdFromUrl('https://insis.vse.cz/katalog/syllabus.pl?predmet=12345')).toBe(12345)
		})

		it('returns null for a URL with no predmet param', () => {
			expect(ExtractInSISCourseService.extractIdFromUrl('https://insis.vse.cz/')).toBeNull()
		})

		it('returns null for null input', () => {
			expect(ExtractInSISCourseService.extractIdFromUrl(null as unknown as string)).toBeNull()
		})
	})

	describe('extractIdFromHtml', () => {
		it('returns the numeric value from a hidden predmet input', () => {
			const html = '<html><body><input type="hidden" name="predmet" value="12345"></body></html>'
			expect(ExtractInSISCourseService.extractIdFromHtml(html)).toBe(12345)
		})

		it('returns null when no predmet input exists', () => {
			expect(ExtractInSISCourseService.extractIdFromHtml('<html><body></body></html>')).toBeNull()
		})
	})

	describe('isNotFound', () => {
		it('returns true for InSIS not-found error page fixture', () => {
			const html = load('not-found.html')
			expect(ExtractInSISCourseService.isNotFound(html)).toBe(true)
		})

		it('returns false for normal course page', () => {
			expect(ExtractInSISCourseService.isNotFound('<html><body>Kód předmětu: 4IT123</body></html>')).toBe(false)
		})
	})

	describe('extractEnglishFields', () => {
		it('extracts EN syllabus fields from 4SA260 English fixture', () => {
			const html = readFileSync(path.join(dir, 'course-4SA260-en.html'), 'utf-8')
			const result = ExtractInSISCourseService.extractEnglishFields(html)

			expect(result.aims_of_the_course_en).not.toBeNull()
			expect(result.learning_outcomes_en).not.toBeNull()
			expect(result.course_contents_en).not.toBeNull()
			expect(result.prerequisites_en).not.toBeNull()
			expect(result.literature_required_en).not.toBeNull()
			expect(result.literature_recommended_en).not.toBeNull()
		})

		it('returns all nulls for empty HTML', () => {
			const result = ExtractInSISCourseService.extractEnglishFields('<html><body></body></html>')

			expect(result.aims_of_the_course_en).toBeNull()
			expect(result.learning_outcomes_en).toBeNull()
			expect(result.course_contents_en).toBeNull()
			expect(result.special_requirements_en).toBeNull()
			expect(result.literature_required_en).toBeNull()
			expect(result.literature_recommended_en).toBeNull()
			expect(result.prerequisites_en).toBeNull()
			expect(result.recommended_programmes_en).toBeNull()
			expect(result.required_work_experience_en).toBeNull()
		})

		it('treats entire reading section as required when no Recommended: split found', () => {
			const html = `<html><body>
				<table><tbody>
					<tr><td><b><span class="nowrap">Reading: </span></b></td></tr>
					<tr><td><table><tbody>
						<tr><td><b>Basic:</b></td></tr>
						<tr><td>Some required book</td></tr>
					</tbody></table></td></tr>
				</tbody></table>
			</body></html>`
			const result = ExtractInSISCourseService.extractEnglishFields(html)

			expect(result.literature_required_en).not.toBeNull()
			expect(result.literature_recommended_en).toBeNull()
		})
	})
})
