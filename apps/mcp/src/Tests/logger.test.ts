import { expect, it, vi } from 'vitest'

const written = vi.hoisted(() => [] as string[])
vi.mock('pino', async importOriginal => {
	const { default: pino } = await importOriginal<typeof import('pino')>()
	return { default: Object.assign(pino, { destination: () => ({ write: (line: string) => void written.push(line) }) }) }
})

const { logger } = await import('../Logger/logger')

it('says what failed in the database without the words somebody searched for', () => {
	const error = Object.assign(new Error("Query failed near 'private words'"), {
		code: 'ER_QUERY_TIMEOUT',
		sql: "select * from insis_courses where title like '%private words%'"
	})
	logger.level = 'error'
	logger.error({ err: error }, 'mcp.request_failed')
	expect(written).toHaveLength(1)
	expect(written[0]).toContain('ER_QUERY_TIMEOUT')
	expect(written[0]).not.toContain('private words')
})
