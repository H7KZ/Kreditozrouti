import type { ShareCreateResponse, ShareGetResponse } from '@kreditozrouti/types'
import { CourseUnitTypeValues, DayValues } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import * as z from 'zod'
import { Errors } from '@api/Errors'
import { StoredTimetables } from '@api/Services/StoredTimetables'
import { ClassTimeSchema, listOf, MAX_TIMETABLE_MEETINGS, PeriodSchema, SlotDateSchema, TextSchema } from '@api/Validations'

const ShareableUnitSchema = z.object({
	courseId: z.number(),
	courseIdent: z.string().max(32),
	courseTitle: TextSchema,
	courseTitleCs: TextSchema,
	courseTitleEn: TextSchema,
	unitId: z.number(),
	unitType: z.enum(CourseUnitTypeValues),
	slotId: z.number(),
	day: z.enum(DayValues).optional(),
	date: SlotDateSchema.optional(),
	weeks: z.enum(['odd', 'even']).optional(),
	timeFrom: ClassTimeSchema,
	timeTo: ClassTimeSchema,
	location: TextSchema.optional(),
	lecturer: TextSchema.optional(),
	ects: z.number().optional(),
	snapshotAvailableTypes: listOf(z.enum(CourseUnitTypeValues), 20).optional(),
	period: PeriodSchema.optional()
})

const ShareCreateSchema = z.object({
	units: listOf(ShareableUnitSchema, MAX_TIMETABLE_MEETINGS).refine(units => units.length > 0)
})

export default async function ShareCreateController(req: Request, res: Response<ShareCreateResponse>) {
	const result = await ShareCreateSchema.safeParseAsync(req.body)
	if (!result.success) throw Errors.validation(result.error.issues)

	const share: ShareGetResponse = { units: result.data.units, createdAt: new Date().toISOString() }
	return res.status(201).json({ id: await StoredTimetables.store('share', share, req.ip) })
}
