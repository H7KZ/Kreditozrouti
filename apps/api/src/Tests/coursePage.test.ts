import type { Request, Response } from 'express'
import { expect, it, vi } from 'vitest'

vi.mock('@api/logger', () => ({ logger: { child: () => ({}) } }))
vi.mock('@api/clients', () => ({ mysql: {}, redis: {} }))
const search = vi.hoisted(() => vi.fn(() => Promise.reject<{ courses: []; total: number }>(new Error('searched'))))
const countFilters = vi.hoisted(() => vi.fn(() => Promise.resolve({ levels: [] })))
vi.mock('@api/Services/CourseService', () => ({ default: { getCoursesWithRelations: search, getCourseFacets: countFilters } }))
vi.mock('@api/Services/StudologService', () => ({ default: { getKnownStats: () => Promise.resolve(new Map()) } }))
vi.mock('@api/Context/LoggerAPIContext', () => ({ default: { add: () => undefined } }))

const { default: CoursesController } = await import('../Controllers/Courses/CoursesController')

it('refuses a page of more than 100 courses', async () => {
	const ask = (limit: number) => CoursesController({ body: { limit, offset: 0 } } as Request, {} as Response)

	await expect(ask(101)).rejects.toMatchObject({ type: 'VALIDATION', details: { issues: [{ path: ['limit'] }] } })
	await expect(ask(100)).rejects.toThrow('searched')
})

it('counts the filters only for who shows them', async () => {
	search.mockResolvedValue({ courses: [], total: 7 })
	const ask = async (body: object) => {
		const send = vi.fn()
		await CoursesController({ body } as Request, { status: () => ({ send }) } as unknown as Response)
		return send.mock.calls[0]?.[0] as unknown
	}
	countFilters.mockClear()

	expect(await ask({ limit: 1, facets: false })).toMatchObject({ facets: {}, meta: { total: 7 } })
	expect(countFilters).not.toHaveBeenCalled()
	expect(await ask({ limit: 1 })).toMatchObject({ facets: { levels: [] } })
})
