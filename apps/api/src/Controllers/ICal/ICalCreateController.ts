import { randomBytes } from 'crypto'
import type { ICalCreateResponse } from '@kreditozrouti/types'
import { CourseUnitTypeValues, DayValues } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import * as z from 'zod'
import { redis } from '@api/clients'
import { Errors } from '@api/Errors'
import { ClassTimeSchema, MAX_TIMETABLE_MEETINGS, SlotDateSchema } from '@api/Validations'

const ICAL_TTL_SECONDS = 180 * 24 * 60 * 60 // 180 days

const ICalUnitSchema = z.object({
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
	lecturer: z.string().optional()
})

const ICalConfigSchema = z.object({
	slotId: z.number(),
	title: z.string(),
	location: z.string(),
	description: z.string()
})

const ICalCreateSchema = z.object({
	units: z.array(ICalUnitSchema).min(1).max(MAX_TIMETABLE_MEETINGS),
	configs: z.array(ICalConfigSchema).min(1).max(MAX_TIMETABLE_MEETINGS),
	semesterStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	semesterEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	name: z.string().max(100).optional()
})

export default async function ICalCreateController(req: Request, res: Response<ICalCreateResponse>) {
	const result = await ICalCreateSchema.safeParseAsync(req.body)
	if (!result.success) throw Errors.validation(result.error.issues)

	const id = randomBytes(6).toString('base64url')
	await redis.set(`ical:${id}`, JSON.stringify(result.data), 'EX', ICAL_TTL_SECONDS)

	return res.status(201).json({ id })
}
