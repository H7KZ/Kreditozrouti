import { randomBytes } from 'crypto'
import type { ShareCreateResponse, ShareGetResponse } from '@kreditozrouti/types'
import { CourseUnitTypeValues, DayValues } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import * as z from 'zod'
import { redis } from '@api/clients'
import { Errors } from '@api/Errors'
import { ClassTimeSchema, MAX_TIMETABLE_MEETINGS, PeriodSchema, SlotDateSchema } from '@api/Validations'

const SHARE_TTL_SECONDS = 180 * 24 * 60 * 60 // 180 days

const ShareableUnitSchema = z.object({
	courseId: z.number(),
	courseIdent: z.string(),
	courseTitle: z.string(),
	courseTitleCs: z.string(),
	courseTitleEn: z.string(),
	unitId: z.number(),
	unitType: z.enum(CourseUnitTypeValues),
	slotId: z.number(),
	day: z.enum(DayValues).optional(),
	date: SlotDateSchema.optional(),
	weeks: z.enum(['odd', 'even']).optional(),
	timeFrom: ClassTimeSchema,
	timeTo: ClassTimeSchema,
	location: z.string().optional(),
	lecturer: z.string().optional(),
	ects: z.number().optional(),
	snapshotAvailableTypes: z.array(z.enum(CourseUnitTypeValues)).optional(),
	period: PeriodSchema.optional()
})

const ShareCreateSchema = z.object({
	units: z.array(ShareableUnitSchema).min(1).max(MAX_TIMETABLE_MEETINGS)
})

export default async function ShareCreateController(req: Request, res: Response<ShareCreateResponse>) {
	const result = await ShareCreateSchema.safeParseAsync(req.body)
	if (!result.success) throw Errors.validation(result.error.issues)

	const id = randomBytes(6).toString('base64url') // ~8 URL-safe chars, 48 bits entropy
	const share: ShareGetResponse = { units: result.data.units, createdAt: new Date().toISOString() }
	await redis.set(`share:${id}`, JSON.stringify(share), 'EX', SHARE_TTL_SECONDS)

	return res.status(201).json({ id })
}
