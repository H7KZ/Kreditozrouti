import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

/** Fills a dozen threads, as the connections to a missing Redis do, and then looks up a host name. */
const program = `
	const { pbkdf2 } = require('node:crypto')
	const order = []
	for (let i = 0; i < 12; i++) pbkdf2('a', 'b', 1_500_000, 64, 'sha512', () => order.push('blocked thread'))
	require('node:dns').lookup('localhost', () => { console.log(order.length); process.exit() })
`

it('a host name is found while a dozen threads of the image are blocked', () => {
	const dockerfile = readFileSync(path.join(import.meta.dirname, '../../Dockerfile'), 'utf8')
	const threads = /^ENV UV_THREADPOOL_SIZE=(\d+)$/m.exec(dockerfile)?.[1]
	const env = { ...process.env, ...(threads ? { UV_THREADPOOL_SIZE: threads } : {}) }
	expect(execFileSync(process.execPath, ['-e', program], { env, encoding: 'utf8' }).trim()).toBe('0')
}, 30_000)
