import type { StudyPlansFilter, StudyPlansResponseDTO } from '@kreditozrouti/types'
import { redis } from '@api/clients'

const FACET_CACHE_TTL = 300
const FACET_CACHE_PREFIX = 'studyplan:facets:'

/** A sorted copy: the caller still uses the filter it passed. */
function sorted<T>(values: readonly T[] | undefined): T[] | undefined {
	return values && [...values].sort()
}

export class StudyPlanCacheService {
	/**
	 * Builds a stable Redis cache key from the given filters by sorting all array values
	 * before base64-encoding the JSON representation.
	 *
	 * @param {StudyPlansFilter} filters - The full filter object to hash into a cache key.
	 * @returns {string} Redis key scoped to `studyplan:facets:`.
	 */
	public static buildFacetCacheKey(filters: StudyPlansFilter): string {
		const relevantFilters = {
			faculty_ids: sorted(filters.faculty_ids),
			semesters: sorted(filters.semesters),
			years: sorted(filters.years),
			levels: sorted(filters.levels),
			mode_of_studies: sorted(filters.mode_of_studies),
			study_lengths: sorted(filters.study_lengths),
			has_course_ids: sorted(filters.has_course_ids),
			has_course_idents: sorted(filters.has_course_idents)
		}

		const hash = Buffer.from(JSON.stringify(relevantFilters)).toString('base64')
		return `${FACET_CACHE_PREFIX}${hash}`
	}

	/**
	 * Attempts to read the facets payload from Redis. Returns null on cache miss or any error.
	 * Cache reads are best-effort - errors are swallowed.
	 *
	 * @param {string} key - Redis cache key produced by {@link buildFacetCacheKey}.
	 * @returns {Promise<StudyPlansResponseDTO['facets'] | null>} Parsed facets object, or null on miss/error.
	 */
	public static async readFacetsFromCache(key: string): Promise<StudyPlansResponseDTO['facets'] | null> {
		try {
			const cached = await redis.get(key)
			return cached ? (JSON.parse(cached) as StudyPlansResponseDTO['facets']) : null
		} catch {
			return null
		}
	}

	/**
	 * Writes the computed facets payload to Redis with the configured TTL.
	 * Errors are swallowed - cache writes are best-effort.
	 *
	 * @param {string} key - Redis cache key produced by {@link buildFacetCacheKey}.
	 * @param {StudyPlansResponseDTO['facets']} facets - The computed facets payload to store.
	 * @returns {Promise<void>}
	 */
	public static async writeFacetsToCache(key: string, facets: StudyPlansResponseDTO['facets']): Promise<void> {
		try {
			await redis.setex(key, FACET_CACHE_TTL, JSON.stringify(facets))
		} catch {
			// Silently fail - cache is best-effort
		}
	}
}
