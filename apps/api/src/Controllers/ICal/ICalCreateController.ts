import type { ICalCreateResponse } from '@kreditozrouti/types'
import { CourseUnitTypeValues, DayValues } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import * as z from 'zod'
import { Errors } from '@api/Errors'
import { StoredTimetables } from '@api/Services/StoredTimetables'
import { ClassTimeSchema, listOf, MAX_TIMETABLE_MEETINGS, SlotDateSchema, TextSchema } from '@api/Validations'

const ICalUnitSchema = z.object({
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
	lecturer: TextSchema.optional()
})

const ICalConfigSchema = z.object({
	slotId: z.number(),
	title: TextSchema,
	location: TextSchema,
	description: z.string().max(2000)
})

const ICalCreateSchema = z.object({
	units: listOf(ICalUnitSchema, MAX_TIMETABLE_MEETINGS).refine(units => units.length > 0),
	configs: listOf(ICalConfigSchema, MAX_TIMETABLE_MEETINGS).refine(configs => configs.length > 0),
	semesterStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	semesterEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	name: z.string().max(100).optional()
})

export default async function ICalCreateController(req: Request, res: Response<ICalCreateResponse>) {
	const result = await ICalCreateSchema.safeParseAsync(req.body)
	if (!result.success) throw Errors.validation(result.error.issues)

	return res.status(201).json({ id: await StoredTimetables.store('ical', result.data, req.ip) })
}
