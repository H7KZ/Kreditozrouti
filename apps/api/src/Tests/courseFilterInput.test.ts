import type { Database } from '@kreditozrouti/types'
import { CourseFacetService, CourseFilterBuilder } from '@kreditozrouti/core/course-search'
import * as constants from '@kreditozrouti/core/domain'
import { DummyDriver, Kysely, MysqlAdapter, MysqlIntrospector, MysqlQueryCompiler } from 'kysely'
import { afterEach, describe, expect, it, vi } from 'vitest'

const db = new Kysely<Database>({
	dialect: {
		createAdapter: () => new MysqlAdapter(),
		createDriver: () => new DummyDriver(),
		createIntrospector: database => new MysqlIntrospector(database),
		createQueryCompiler: () => new MysqlQueryCompiler()
	}
})

afterEach(() => vi.restoreAllMocks())

describe('tables that translate the values of a filter', () => {
	const tables = Object.entries(constants).filter(([name]) => name.endsWith('NORM'))

	it.each(tables)('%s knows its own keys only', (_name, table) => {
		for (const inherited of Object.getOwnPropertyNames(Object.prototype)) expect((table as Record<string, unknown>)[inherited]).toBeUndefined()
	})
})

describe('counts next to the filters', () => {
	it('leave no failure behind that nobody waits for', async () => {
		const forgotten = vi.fn()
		process.on('unhandledRejection', forgotten)
		vi.spyOn(CourseFilterBuilder, 'buildFilterQuery').mockImplementation(() => {
			throw new Error('cannot be built')
		})

		await expect(CourseFacetService.computeAllFacets(db, {})).rejects.toThrow('cannot be built')
		await new Promise(resolve => setImmediate(resolve))

		process.off('unhandledRejection', forgotten)
		expect(forgotten).not.toHaveBeenCalled()
	})
})
