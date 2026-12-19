import { DayValues, InSISSemesterValues } from '@kreditozrouti/types'
import * as z from 'zod'

export const SemesterSchema = z.enum(InSISSemesterValues)

export const DaySchema = z.enum(DayValues)

export const TimeSelectionSchema = z
	.object({
		slot_id: z.number().optional(),
		day: DaySchema.nullable().optional(),
		date: z.coerce.date().nullable().optional(),
		time_from: z.coerce.number().min(0).max(1439),
		time_to: z.coerce.number().min(0).max(1439)
	})
	.refine(data => (data.day ?? data.date) !== undefined, {
		message: 'Either day or date must be provided',
		path: ['day', 'date']
	})
	.refine(data => data.time_from < data.time_to, {
		message: 'time_from must be less than time_to',
		path: ['time_from', 'time_to']
	})

export type TimeSelection = z.infer<typeof TimeSelectionSchema>

/** Operator commands take a page address; the scraper asks nothing but InSIS. */
export const InSISUrlSchema = z
	.string()
	.refine(url => URL.canParse(url) && new URL(url).origin === 'https://insis.vse.cz', { message: 'Must be a https://insis.vse.cz address' })

/** Semesters an operator asks to scrape. */
export const ScrapePeriodsSchema = z.array(z.object({ semester: SemesterSchema.nullable(), year: z.coerce.number().int() }))
