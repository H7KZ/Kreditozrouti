import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const html = readFileSync(path.join(import.meta.dirname, '../../index.html'), 'utf8')
const script = /<script id="asset-recovery">([\s\S]*?)<\/script>/.exec(html)![1]!

const ORIGIN = 'https://example.test'
const files = [`${ORIGIN}/assets/index.css`, `${ORIGIN}/assets/index.js`]

/** Runs the inline script of the page in a fake browser whose downloads fail as the given list says. */
function openPage(storage: Map<string, string>, failures: boolean[] = []) {
	const listeners: Record<string, (event: unknown) => void> = {}
	const reload = vi.fn()
	const download = vi.fn<(url: string) => Promise<unknown>>(() =>
		failures.shift() ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) })
	)
	const run = new Function('location', 'document', 'sessionStorage', 'addEventListener', 'fetch', script)
	run(
		{ origin: ORIGIN, reload },
		{ readyState: 'complete', querySelectorAll: () => [...files.map(src => ({ src })), { href: 'https://fonts.example/css' }, { src: files[0] }] },
		{ getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
		(type: string, listener: (event: unknown) => void) => (listeners[type] = listener),
		download
	)
	return { reload, download, fail: (tagName: string, src: string) => listeners.error!({ target: { tagName, src } }) }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('recovery of a page whose files were lost', () => {
	it('downloads every file of the page once, trying again when one breaks, then reloads, also if the last request breaks', async () => {
		const page = openPage(new Map(), [true, false, true, false, true])
		page.fail('SCRIPT', files[1]!)
		page.fail('LINK', files[0]!)
		await vi.runAllTimersAsync()

		expect(page.download.mock.calls.map(([url]) => url)).toEqual([files[0], files[0], files[1], files[1], '/favicon/favicon.svg'])
		expect(page.reload).toHaveBeenCalledTimes(1)
	})

	it('does not reload while the connection stays broken', async () => {
		const page = openPage(new Map(), Array<boolean>(20).fill(true))
		page.fail('SCRIPT', files[1]!)
		await vi.runAllTimersAsync()
		expect(page.reload).not.toHaveBeenCalled()
	})

	it('gives up after five reloads within a minute', async () => {
		const storage = new Map<string, string>()
		const reloads = []
		for (let i = 0; i < 7; i++) {
			const page = openPage(storage)
			page.fail('SCRIPT', files[1]!)
			await vi.runAllTimersAsync()
			reloads.push(page.reload.mock.calls.length)
		}
		expect(reloads).toEqual([1, 1, 1, 1, 1, 0, 0])
	})

	it('ignores files of other sites and images', async () => {
		const page = openPage(new Map())
		page.fail('LINK', 'https://fonts.example/css')
		page.fail('IMG', `${ORIGIN}/assets/logo.png`)
		await vi.runAllTimersAsync()
		expect(page.download).not.toHaveBeenCalled()
	})
})
