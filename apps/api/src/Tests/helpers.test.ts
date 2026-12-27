import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { makeFixtureLoaders } from './helpers.js'

let dir: string
beforeEach(() => {
	dir = mkdtempSync(path.join(tmpdir(), 'fixtures-'))
})
afterEach(() => {
	vi.unstubAllEnvs()
	rmSync(dir, { recursive: true })
})

it('fails for a missing expected fixture and writes none', () => {
	vi.stubEnv('FORCE_FIXTURES', '')
	expect(() => makeFixtureLoaders(dir).expected('course.json', { id: 1 })).toThrow('Missing expected fixture course.json')
	expect(existsSync(path.join(dir, 'course.json'))).toBe(false)
})

it('writes it when fixtures are regenerated', () => {
	vi.stubEnv('FORCE_FIXTURES', '1')
	makeFixtureLoaders(dir).expected('course.json', { id: 1 })
	expect(JSON.parse(readFileSync(path.join(dir, 'course.json'), 'utf8'))).toEqual({ id: 1 })
})
