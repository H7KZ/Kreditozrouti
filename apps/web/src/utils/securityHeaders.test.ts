import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.join(import.meta.dirname, '../..')
const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`

function headersFor(html: string): string {
	const dir = mkdtempSync(path.join(tmpdir(), 'headers-'))
	try {
		writeFileSync(path.join(dir, 'index.html'), html)
		execFileSync(process.execPath, [path.join(root, 'security-headers.mjs'), path.join(dir, 'index.html'), path.join(dir, 'out.conf')])
		return readFileSync(path.join(dir, 'out.conf'), 'utf8')
	} finally {
		rmSync(dir, { recursive: true })
	}
}

/** The blocks of `nginx.conf` that answer requests, by what they match. */
function locations(): Map<string, string> {
	const config = readFileSync(path.join(root, 'nginx.conf'), 'utf8')
	return new Map([...config.matchAll(/^ {4}location (.+) \{\n([\s\S]*?)\n {4}\}/gm)].map(([, match, body]) => [match!, body!]))
}

// Every test starts a process, which can take many seconds to start on a busy machine.
describe('security headers', { timeout: 60_000 }, () => {
	it('allow exactly the inline code the page has, and stop nothing yet', () => {
		const headers = headersFor(
			'<style>a{}</style><script>run()</script><!-- <script>old()</script> --><script type="application/ld+json">{}</script><script type="module" src="/x.js"></script>'
		)
		const policy = /Content-Security-Policy-Report-Only "([^"]+)"/.exec(headers)![1]!

		expect(policy).toContain(`script-src 'self' ${hash('run()')};`)
		expect(policy).toContain(`style-src 'self' https://fonts.googleapis.com ${hash('a{}')};`)
		expect(policy).not.toContain('unsafe')
		expect(headers).not.toMatch(/Content-Security-Policy "/)
	})

	it('cover every inline script of the real page', () => {
		const html = readFileSync(path.join(root, 'index.html'), 'utf8').replaceAll('\r\n', '\n')
		const headers = headersFor(html)
		const scripts = [...html.matchAll(/<script(?: id="[\w-]+")?>([\s\S]*?)<\/script>/g)]

		expect(scripts.length).toBeGreaterThan(1)
		for (const [, script] of scripts) expect(headers).toContain(hash(script!))
	})

	it('are sent from every location, because nginx does not inherit them', () => {
		expect(locations().size).toBeGreaterThanOrEqual(4)
		for (const [match, body] of locations()) {
			if (match === '@other_containers') continue
			expect(body, match).toContain('include /etc/nginx/snippets/security-headers.conf;')
		}
		// Its answers come from another container with these headers, and a browser takes a policy sent twice as two.
		expect(locations().get('@other_containers')).toContain('add_header_inherit off;')
	})
})

it('a file this container does not have is asked for in the others once, and its absence is not remembered by a cache', () => {
	expect(locations().get('/assets')).toContain('error_page 404 = @other_containers;')
	const others = locations().get('@other_containers')!
	expect(others).toContain('proxy_next_upstream error timeout http_404;')
	expect(others).toContain('proxy_set_header X-Asked-By-Web 1;')
	expect(others).toMatch(/if \(\$http_x_asked_by_web\) \{\s*return 404;/)
	expect(locations().get('@gone')).toContain('"no-store" always')
})

it('the site never answers for the api or MCP', () => {
	const [first, body] = [...locations()][0]!
	const pattern = new RegExp(first.replace(/^~ /, ''))

	for (const url of ['/api', '/api/health', '/api/v1/x.png', '/mcp', '/mcp/health']) expect(url).toMatch(pattern)
	for (const url of ['/', '/courses', '/docs/api-guide', '/apiary']) expect(url).not.toMatch(pattern)

	expect(body).toContain('add_header Retry-After')
	expect(body).toContain('"no-store" always')
	expect(JSON.parse(/return 503 '(.+)';/.exec(body)![1]!)).toMatchObject({ type: 'UNAVAILABLE' })
})
