import { DayValues, InSISSemesterValues } from '@kreditozrouti/types'
import * as z from 'zod'

/**
 * A list whose length is checked before anything in it is read. Every list of a request has a limit, well above what a student
 * can choose.
 */
export function listOf<T extends z.ZodType>(item: T, max: number) {
	return z.array(z.unknown()).max(max).pipe(z.array(item))
}

/** A value of a filter or a name. The longest that InSIS has is 348 characters. */
export const TextSchema = z.string().max(500)

/** Most courses or plans one request can name by their id. */
export const MAX_IDS = 300

export const SemesterSchema = z.enum(InSISSemesterValues)

export const DaySchema = z.enum(DayValues)

/** Most meetings a shared or exported timetable can hold. Combined study with many single dates needs well over 50. */
export const MAX_TIMETABLE_MEETINGS = 200

/** Date of a class on a single day, as InSIS writes it. */
export const SlotDateSchema = z.string().regex(/^\d{1,2}\.\d{1,2}\.\d{4}$/, 'Must be DD.MM.YYYY')

/** Minutes from midnight, or null: InSIS lists a few classes without a time. */
export const ClassTimeSchema = z.number().int().min(0).max(1439).nullable()

/** A semester of an academic year, by the first calendar year of that year. */
export const PeriodSchema = z.object({ semester: SemesterSchema, year: z.number().int() })

export const TimeSelectionSchema = z
	.object({
		slot_id: z.number().optional(),
		course_id: z.number().optional(),
		weeks: z.enum(['odd', 'even']).optional(),
		period: PeriodSchema.optional(),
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
