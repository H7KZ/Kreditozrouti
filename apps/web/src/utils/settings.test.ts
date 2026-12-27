import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const root = path.join(import.meta.dirname, '../..')
const SCRIPT = '/* __VITE_APP_VERSION_PLACEHOLDER__ */'
const NAMES = [...readFileSync(path.join(root, 'Dockerfile'), 'utf8').matchAll(/"(__(VITE_\w+)_PLACEHOLDER__)"/g)].map(([, placeholder, name]) => ({
	placeholder: placeholder!,
	name: name!
}))

let site: string

/** Runs what the container runs before nginx, on a site that holds every placeholder. */
function start(settings: Record<string, string>): { page: string; output: string } {
	const output = execFileSync('sh', [path.join(root, 'docker-entrypoint.sh').replaceAll('\\', '/')], {
		env: { PATH: process.env.PATH, DIST_DIR: site.replaceAll('\\', '/'), ...settings },
		encoding: 'utf8'
	})
	return { page: readFileSync(path.join(site, 'index.html'), 'utf8'), output }
}

beforeEach(() => {
	site = mkdtempSync(path.join(tmpdir(), 'site-'))
	mkdirSync(path.join(site, 'assets'))
	writeFileSync(path.join(site, 'index.html'), NAMES.map(({ name, placeholder }) => `<meta name="${name}" content="${placeholder}">`).join('\n'))
	writeFileSync(path.join(site, 'assets/index-abc.js'), SCRIPT)
})
afterEach(() => rmSync(site, { recursive: true }))

// Starts a real shell and its tools, which takes seconds on Windows while other checks run.
describe('settings of the container', { timeout: 30_000 }, () => {
	it('change the page, which is never cached, and no file that is cached for good', () => {
		const { page } = start({ VITE_APP_VERSION: '1.2.3' })
		expect(page).toContain('<meta name="VITE_APP_VERSION" content="1.2.3">')
		expect(readdirSync(path.join(site, 'assets'))).toEqual(['index-abc.js'])
		expect(readFileSync(path.join(site, 'assets/index-abc.js'), 'utf8')).toBe(SCRIPT)
	})

	it('leave no placeholder behind when they are not set', () => {
		const { page } = start({})
		expect(NAMES.length).toBeGreaterThan(2)
		expect(page).not.toContain('PLACEHOLDER')
		expect(page).toContain('<meta name="VITE_FARO_COLLECTOR_URL" content="">')
	})

	it('are all put into the page by the build', () => {
		const list = /PAGE_SETTINGS = \[([^\]]*)\]/.exec(readFileSync(path.join(root, 'vite.config.ts'), 'utf8'))![1]!
		expect([...list.matchAll(/VITE_\w+/g)].map(([name]) => name).sort()).toEqual(NAMES.map(({ name }) => name).sort())
	})

	it('stay one value whatever characters they have', () => {
		const { page } = start({ VITE_APP_VERSION: String.raw`a|b&c\1"><script>` })
		expect(page).toContain(String.raw`<meta name="VITE_APP_VERSION" content="a|b&amp;c\1&quot;>&lt;script>">`)
	})

	it('are not written to the log', () => {
		expect(start({ VITE_UMAMI_WEBSITE_ID: 'do-not-print' }).output).not.toContain('do-not-print')
	})
})
