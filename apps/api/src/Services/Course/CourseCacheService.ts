import type { CoursesFilter, CoursesResponseDTO } from '@kreditozrouti/types'
import { compareTimeSelections } from '@kreditozrouti/core/domain'
import { redis } from '@api/clients'

const FACET_CACHE_TTL = 300
const FACET_CACHE_PREFIX = 'course:facets:'

/** A sorted copy: the caller still uses the filter it passed. */
function sorted<T>(values: readonly T[] | undefined): T[] | undefined {
	return values && [...values].sort()
}

export class CourseCacheService {
	/**
	 * Builds a deterministic Redis cache key for the given course filter set.
	 * Arrays are sorted before hashing to ensure cache-key stability regardless of input ordering.
	 *
	 * @param {CoursesFilter} filters - The full filter object for the current request.
	 * @returns {string} Base64-encoded Redis key prefixed with `course:facets:`.
	 */
	public static buildFacetCacheKey(filters: CoursesFilter): string {
		const relevantFilters = {
			ids: sorted(filters.ids),
			idents: sorted(filters.idents),
			title: filters.title,
			search: filters.search,
			faculty_ids: sorted(filters.faculty_ids),
			semesters: sorted(filters.semesters),
			years: sorted(filters.years),
			levels: sorted(filters.levels),
			ects: sorted(filters.ects),
			mode_of_completions: sorted(filters.mode_of_completions),
			mode_of_deliveries: sorted(filters.mode_of_deliveries),
			languages: sorted(filters.languages),
			assessment_methods: sorted(filters.assessment_methods),
			campuses: sorted(filters.campuses),
			studolog_min_score: filters.studolog_min_score,
			studolog_difficulties: sorted(filters.studolog_difficulties),
			study_plan_ids: sorted(filters.study_plan_ids),
			lecturers: sorted(filters.lecturers),
			groups: sorted(filters.groups),
			categories: sorted(filters.categories),
			include_times: filters.include_times
				? filters.include_times
						.map(t => ({
							day: t.day,
							time_from: t.time_from,
							time_to: t.time_to
						}))
						.sort(compareTimeSelections)
				: undefined,
			exclude_times: filters.exclude_times
				? filters.exclude_times
						.map(t => ({
							day: t.day,
							time_from: t.time_from,
							time_to: t.time_to
						}))
						.sort(compareTimeSelections)
				: undefined,
			completed_course_idents: sorted(filters.completed_course_idents)
		}

		const hash = Buffer.from(JSON.stringify(relevantFilters)).toString('base64')
		return `${FACET_CACHE_PREFIX}${hash}`
	}

	/**
	 * Reads parsed facets from the Redis cache. Errors are swallowed (cache is best-effort).
	 *
	 * @param {string} key - Redis cache key.
	 * @returns {Promise<CoursesResponseDTO['facets'] | null>} Parsed facets or null on miss or error.
	 */
	public static async readFacetsFromCache(key: string): Promise<CoursesResponseDTO['facets'] | null> {
		try {
			const cached = await redis.get(key)
			return cached ? (JSON.parse(cached) as CoursesResponseDTO['facets']) : null
		} catch {
			return null
		}
	}

	/**
	 * Writes computed facets to the Redis cache with a 300-second TTL. Errors are swallowed
	 * (cache is best-effort).
	 *
	 * @param {string} key - Redis cache key.
	 * @param {CoursesResponseDTO['facets']} facets - Computed facets payload to cache.
	 */
	public static async writeFacetsToCache(key: string, facets: CoursesResponseDTO['facets']): Promise<void> {
		try {
			await redis.setex(key, FACET_CACHE_TTL, JSON.stringify(facets))
		} catch {
			// Silently fail cache write
		}
	}
}
