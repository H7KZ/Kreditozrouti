import DOMPurify from 'dompurify'
import { marked } from 'marked'

/**
 * Text formatting only. Without images, forms, classes and styles a text can neither load anything from another host nor
 * draw over the page around it.
 */
const FORMATTING = {
	ALLOWED_TAGS: [
		...['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'blockquote', 'pre', 'code', 'ul', 'ol', 'li', 'a'],
		...['strong', 'b', 'em', 'i', 'u', 's', 'del', 'sub', 'sup', 'table', 'thead', 'tbody', 'tr', 'th', 'td']
	],
	ALLOWED_ATTR: ['href', 'start', 'align', 'colspan', 'rowspan'],
	ALLOW_DATA_ATTR: false,
	ALLOW_ARIA_ATTR: false
}

/**
 * Render untrusted markdown/text (e.g. scraped InSIS syllabus fields) to a safe
 * HTML string for use in `v-html`.
 *
 * `marked` does not sanitize its output and passes raw HTML through untouched,
 * so scraped content like `<img src=x onerror=alert(1)>` would execute. Every
 * value rendered via `v-html` must therefore go through DOMPurify first. This is
 * the single sanctioned markdown-to-HTML sink for the web app. The words of a removed element stay.
 */
export function renderMarkdown(value: string): string {
	if (!value) return ''
	const html = marked.parse(value, { async: false })
	return DOMPurify.sanitize(html, FORMATTING)
}
