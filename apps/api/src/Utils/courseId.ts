import { Request } from 'express'
import * as z from 'zod'
import { Errors } from '@api/Errors'

const ParamsSchema = z.object({ id: z.coerce.number().int().positive() })

/** The course a route is about. The limits and the controllers both use it, so `0216` and `216` are one course to all of them. */
export function parseCourseId(req: Request): number {
	const result = ParamsSchema.safeParse(req.params)
	if (!result.success) throw Errors.validation(result.error.issues)
	return result.data.id
}
