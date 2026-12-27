// Writes the nginx snippet with the security headers of the site for a built index.html:
//
//   node security-headers.mjs dist/index.html security-headers.conf
//
// The policy allows inline scripts and styles by hash, so it has to be computed from the page that is served.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Script types a browser runs; anything else, such as JSON-LD, is data and needs no permission. */
const RUNNABLE = new Set(['', 'module', 'text/javascript'])

const hash = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`

function inlineHashes(html, tag) {
	const elements = html.replace(/<!--[\s\S]*?-->/g, '').matchAll(new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)</${tag}>`, 'g'))
	return [...elements]
		.filter(([, attributes]) => !/\ssrc=/.test(attributes) && RUNNABLE.has(/\stype="([^"]*)"/.exec(attributes)?.[1] ?? ''))
		.map(([, , content]) => hash(content))
}

export function contentSecurityPolicy(html) {
	const directives = {
		'default-src': ["'self'"],
		'script-src': ["'self'", ...inlineHashes(html, 'script')],
		'style-src': ["'self'", 'https://fonts.googleapis.com', ...inlineHashes(html, 'style')],
		'font-src': ["'self'", 'https://fonts.gstatic.com'],
		'img-src': ["'self'", 'data:', 'blob:'],
		'connect-src': ["'self'"],
		'object-src': ["'none'"],
		'base-uri': ["'none'"],
		'form-action': ["'self'"],
		'frame-ancestors': ["'none'"]
	}
	return Object.entries(directives)
		.map(([name, sources]) => `${name} ${sources.join(' ')}`)
		.join('; ')
}

/** The headers of every answer, by name. The browser suite sends them too, so it runs under the policy of the site. */
export function securityHeaders(html) {
	return {
		'X-Frame-Options': 'SAMEORIGIN',
		'X-Content-Type-Options': 'nosniff',
		'Referrer-Policy': 'strict-origin-when-cross-origin',
		// Report only: a browser says in its console what it would stop, and stops nothing.
		'Content-Security-Policy-Report-Only': contentSecurityPolicy(html)
	}
}

function nginxSnippet(html) {
	return Object.entries(securityHeaders(html))
		.map(([name, value]) => `add_header ${name} "${value}" always;\n`)
		.join('')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const [page, output] = process.argv.slice(2)
	fs.writeFileSync(output, nginxSnippet(fs.readFileSync(page, 'utf8')))
}
