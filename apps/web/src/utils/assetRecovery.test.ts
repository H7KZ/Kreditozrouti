import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const html = readFileSync(path.join(import.meta.dirname, '../../index.html'), 'utf8')
const script = /<script id="asset-recovery">([\s\S]*?)<\/script>/.exec(html)![1]!

const ORIGIN = 'https://example.test'
const files = [`${ORIGIN}/assets/index.css`, `${ORIGIN}/assets/index.js`]

const PROBE = '/favicon/favicon.svg'

type Outcome = 'broken' | number

/** Runs the inline script of the page in a fake browser whose downloads end as listed, then succeed. */
function openPage({ storage = new Map<string, string>(), outcomes = [] as Outcome[], readyState = 'complete' } = {}) {
	const listeners: Record<string, (event?: unknown) => void> = {}
	const reload = vi.fn()
	const download = vi.fn<(url: string) => Promise<unknown>>(() => {
		const outcome = outcomes.shift() ?? 200
		if (outcome === 'broken') return Promise.reject(new TypeError('Failed to fetch'))
		return Promise.resolve({ status: outcome, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) })
	})
	const run = new Function('location', 'document', 'sessionStorage', 'addEventListener', 'dispatchEvent', 'fetch', script)
	run(
		{ origin: ORIGIN, reload },
		{ readyState, querySelectorAll: () => [...files.map(src => ({ src })), { href: 'https://fonts.example/css' }, { src: files[0] }] },
		{ getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
		(type: string, listener: (event?: unknown) => void) => (listeners[type] = listener),
		vi.fn(),
		download
	)
	return {
		reload,
		urls: () => download.mock.calls.map(([url]) => url),
		parsed: () => listeners.DOMContentLoaded!(),
		fail: (tagName: string, src: string) => listeners.error!({ target: { tagName, src } })
	}
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('recovery of a page whose files were lost', () => {
	it('downloads every file of the page, then reloads, on a server that breaks every second request', async () => {
		const page = openPage({ outcomes: ['broken', 200, 'broken', 200, 'broken', 200, 'broken'] })
		page.fail('SCRIPT', files[1]!)
		page.fail('LINK', files[0]!)
		await vi.runAllTimersAsync()

		expect(page.urls()).toEqual([files[0], files[0], files[1], files[1], PROBE, PROBE, PROBE])
		expect(page.reload).toHaveBeenCalledTimes(1)
	})

	it('reloads when an old file is gone after a deploy', async () => {
		const page = openPage({ outcomes: [404, 404] })
		page.fail('SCRIPT', files[1]!)
		await vi.runAllTimersAsync()
		expect(page.reload).toHaveBeenCalledTimes(1)
	})

	it.each([
		['the connection stays broken', Array<Outcome>(20).fill('broken')],
		['the server is down', Array<Outcome>(20).fill(502)],
		['only the cache still answers', [200, 200, ...Array<Outcome>(20).fill('broken')] as Outcome[]]
	])('keeps the page while %s, and tries again at the next failure', async (_name, outcomes) => {
		const page = openPage({ outcomes })
		page.fail('SCRIPT', files[1]!)
		await vi.runAllTimersAsync()
		expect(page.reload).not.toHaveBeenCalled()

		outcomes.length = 0
		page.fail('SCRIPT', files[1]!)
		await vi.runAllTimersAsync()
		expect(page.reload).toHaveBeenCalledTimes(1)
	})

	it('waits until the page is parsed, so that it knows all its files', async () => {
		const page = openPage({ readyState: 'loading' })
		page.fail('LINK', files[0]!)
		await vi.runAllTimersAsync()
		expect(page.urls()).toEqual([])

		page.parsed()
		await vi.runAllTimersAsync()
		expect(page.reload).toHaveBeenCalledTimes(1)
	})

	it('gives up after five reloads within a minute', async () => {
		const storage = new Map<string, string>()
		const reloads = []
		for (let i = 0; i < 7; i++) {
			const page = openPage({ storage })
			page.fail('SCRIPT', files[1]!)
			await vi.runAllTimersAsync()
			reloads.push(page.reload.mock.calls.length)
		}
		expect(reloads).toEqual([1, 1, 1, 1, 1, 0, 0])
	})

	it('tries again in the same page once the minute is over', async () => {
		const page = openPage({ storage: new Map([['kreditozrouti:asset-recovery', JSON.stringify(Array(5).fill(Date.now()))]]) })
		page.fail('SCRIPT', files[1]!)
		await vi.advanceTimersByTimeAsync(60_000)
		page.fail('SCRIPT', files[1]!)
		await vi.runAllTimersAsync()
		expect(page.reload).toHaveBeenCalledTimes(1)
	})

	it('ignores files of other sites and images', async () => {
		const page = openPage()
		page.fail('LINK', 'https://fonts.example/css')
		page.fail('IMG', `${ORIGIN}/assets/logo.png`)
		await vi.runAllTimersAsync()
		expect(page.urls()).toEqual([])
	})
})
