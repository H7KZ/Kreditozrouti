// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown'

const COURSES = path.join(import.meta.dirname, '../../../../fixtures/courses')
const SYLLABUS_FIELDS = [
	'aims_of_the_course',
	'learning_outcomes',
	'course_contents',
	'literature_required',
	'literature_recommended',
	'special_requirements',
	'recommended_programmes',
	'required_work_experience'
]

describe('renderMarkdown', () => {
	it('renders basic markdown to HTML', () => {
		const html = renderMarkdown('**bold** and *italic*')
		expect(html).toContain('<strong>bold</strong>')
		expect(html).toContain('<em>italic</em>')
	})

	it('renders links generated from markdown', () => {
		const html = renderMarkdown('[VSE](https://vse.cz)')
		expect(html).toContain('href="https://vse.cz"')
	})

	it('strips an img onerror payload but keeps the safe attributes', () => {
		const html = renderMarkdown('<img src=x onerror=alert(1)>')
		expect(html).not.toContain('onerror')
		expect(html).not.toContain('alert(1)')
	})

	it('leaves a text no say in how it looks or where it stands', () => {
		const html = renderMarkdown('<p class="fixed inset-0" id="app" style="position: fixed" data-x="1" aria-label="other">covered</p>')
		expect(html.trim()).toBe('<p>covered</p>')
	})

	it('strips inline script tags from raw HTML', () => {
		const html = renderMarkdown('before <script>alert(1)</script> after')
		expect(html).not.toContain('<script>')
		expect(html).not.toContain('alert(1)')
	})

	it('strips javascript: URLs from anchors', () => {
		const html = renderMarkdown('[click](javascript:alert(1))')
		expect(html).not.toContain('javascript:')
	})

	it('strips event handlers injected via raw HTML anchors', () => {
		const html = renderMarkdown('<a href="#" onclick="alert(1)">x</a>')
		expect(html).not.toContain('onclick')
	})

	it('returns an empty string for empty input', () => {
		expect(renderMarkdown('')).toBe('')
	})

	it('lets a text format itself and nothing more', () => {
		const html = renderMarkdown(
			[
				'<style>body { display: none }</style>',
				'<form action="https://example.test"><input name="a"><button>Send</button></form>',
				'<div class="fixed inset-0" id="app" style="position: fixed" data-x="1" aria-hidden="true">covered</div>',
				'<video poster="https://example.test/a.png"></video>',
				'<svg><image href="https://example.test/b.png" /></svg>',
				'',
				'![photo](https://example.test/c.png)',
				'',
				'- [ ] task'
			].join('\n')
		)
		const page = new DOMParser().parseFromString(html, 'text/html')

		expect(page.querySelectorAll('style, form, input, button, img, video, svg, image, div')).toHaveLength(0)
		expect(html).not.toMatch(/ (?:class|id|style|data-x|aria-hidden)=/)
		expect(html).not.toContain('example.test')
		expect(page.body.textContent).toContain('covered')
		expect(page.body.textContent).toContain('task')
	})

	it('takes nothing away from real syllabi', () => {
		const texts = readdirSync(COURSES)
			.filter(file => file.endsWith('.db.json'))
			.flatMap(file => {
				const stored = JSON.parse(readFileSync(path.join(COURSES, file), 'utf8')) as unknown
				return [...syllabusTexts(stored)]
			})

		expect(texts.length).toBeGreaterThan(20)
		for (const text of texts) if (!text.includes('[](')) expect(renderMarkdown(text)).toBe(DOMPurify.sanitize(marked.parse(text, { async: false })))
	})
})

function* syllabusTexts(value: unknown): Generator<string> {
	if (typeof value !== 'object' || value === null) return
	for (const [key, field] of Object.entries(value)) {
		if (typeof field === 'string' && SYLLABUS_FIELDS.includes(key.replace(/_en$/, ''))) yield field
		else yield* syllabusTexts(field)
	}
}
