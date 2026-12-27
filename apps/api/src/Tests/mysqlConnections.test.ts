import { readFileSync } from 'node:fs'
import path from 'node:path'
import { mysqlPoolOptions } from '@kreditozrouti/core/db'
import { afterAll, describe, expect, it, vi } from 'vitest'

/** One dump at a time and a few shells or Adminer tabs. */
const RESERVED_CONNECTIONS = 5
/** A deploy starts the new containers before it stops the old ones. */
const DEPLOY_FACTOR = 2

const created = vi.hoisted((): { connectionLimit?: number }[] => [])
vi.mock('mysql2', () => ({
	createPool: (options: { connectionLimit?: number }) => {
		created.push(options)
		return { on: vi.fn(), end: vi.fn() }
	}
}))

const root = path.resolve(__dirname, '../../../..')
const compose = readFileSync(path.join(root, 'deployment/production/docker-compose.production.yml'), 'utf8')

function replicas(service: string): number {
	const block = new RegExp(`^ {4}${service}:\\r?\\n(?:(?: {5,}.*|\\s*)\\r?\\n)*`, 'm').exec(compose)?.[0] ?? ''
	return Number(/replicas: (\d+)/.exec(block)?.[1])
}

describe('MySQL connections in production', () => {
	afterAll(() => {
		vi.unstubAllEnvs()
	})

	it('stay under the server limit even while a deploy runs old and new containers together', async () => {
		vi.stubEnv('MYSQL_URI', 'mysql://test@127.0.0.1/test')
		const limit = Number(/--max_connections=(\d+)/.exec(compose)?.[1])
		await import('../clients/mysql')
		const api = created[0]?.connectionLimit ?? Infinity
		const mcp = mysqlPoolOptions('mcp', '').connectionLimit

		expect(limit).toBeGreaterThan(0)
		expect(DEPLOY_FACTOR * (replicas('api') * api + replicas('mcp') * mcp) + RESERVED_CONNECTIONS).toBeLessThanOrEqual(limit)
	})
})
