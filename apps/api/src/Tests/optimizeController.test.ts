import type { OptimizeResponseDTO } from '@kreditozrouti/types'
import type { Request, Response } from 'express'
import OptimizerService, { UnknownUnitsError } from '@kreditozrouti/core/services/OptimizerService'
import { afterEach, describe, expect, it, vi } from 'vitest'
import OptimizeController from '@api/Controllers/Optimize/OptimizeController'

vi.mock('@api/clients', () => ({ mysql: {} }))

const course = { course_id: 7, course_ident: '2IBQ20', course_title: 'International Finance', course_title_cs: 'Mezinárodní finance - anglicky' }
const candidate = { units: [], score: { total: 0, gap_minutes: 0, off_preferred_days: 0, campus_conflicts: 0, long_study_blocks: 0 } }

async function ask(body: object) {
	const send = vi.fn()
	await OptimizeController({ body } as Request, { status: () => ({ send }) } as unknown as Response)
	return send.mock.calls[0][0] as Record<string, unknown>
}

afterEach(() => vi.restoreAllMocks())

describe('the optimizer endpoint', () => {
	it('still names the courses in the way a page reads them that was open during the release', async () => {
		vi.spyOn(OptimizerService, 'optimize').mockResolvedValue({
			full_candidates: [],
			removal_candidates: [{ ...candidate, dropped_course: course }]
		} as unknown as OptimizeResponseDTO)
		expect(await ask({ course_ids: [7], constraints: {} })).toMatchObject({
			removal_candidates: [{ dropped_course: course, dropped_course_id: 7, dropped_course_title: 'International Finance' }]
		})
	})

	it('answers a class of a foreign course as a mistake of the caller, not of the server', async () => {
		vi.spyOn(OptimizerService, 'optimize').mockRejectedValue(new UnknownUnitsError('Locked units do not belong to the requested courses: 9'))
		await expect(ask({ course_ids: [7], constraints: {}, locked_unit_ids: [9] })).rejects.toMatchObject({ status: 403, type: 'VALIDATION' })
	})
})
