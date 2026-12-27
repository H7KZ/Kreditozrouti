import type { CoursesFilter, Database } from '@kreditozrouti/types'
import type { Kysely } from 'kysely'
import { findCoursesByText } from './courseText.js'
import { findExcludedCourses } from './timetableClash.js'

/** Search filters after `exclude_times` and `search` were turned into courses. */
export type ResolvedCoursesFilter = Partial<Omit<CoursesFilter, 'exclude_times' | 'search'>> & {
	/** Courses that cannot be taken without a clash. */
	clashing_ids?: number[]
	/** Courses that hold the searched text, the best first. */
	found_ids?: number[]
}

/** The list and about fifteen facets of one request ask with the same filter object, so its answer is worked out once. */
const resolved = new WeakMap<object, Promise<ResolvedCoursesFilter>>()

/** Works out the filters that read whole courses, before the queries that only compare columns. */
export function resolveFilters(db: Kysely<Database>, filters: Partial<CoursesFilter>): Promise<ResolvedCoursesFilter> {
	const { exclude_times, search, ...rest } = filters
	const text = search?.trim() ?? ''
	const isSearched = text.length >= 2
	if (!exclude_times?.length && !isSearched) return Promise.resolve(rest)

	let result = resolved.get(filters)
	if (!result) {
		result = Promise.all([
			exclude_times?.length ? findExcludedCourses(db, filters, exclude_times) : undefined,
			isSearched ? findCoursesByText(db, text) : undefined
		]).then(([clashing_ids, found_ids]) => ({ ...rest, ...(clashing_ids && { clashing_ids }), ...(found_ids && { found_ids }) }))
		resolved.set(filters, result)
	}
	return result
}
