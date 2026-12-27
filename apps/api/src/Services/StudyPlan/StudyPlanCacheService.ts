import type { StudyPlansFilter, StudyPlansResponseDTO } from '@kreditozrouti/types'
import { redis } from '@api/clients'
import { facetCacheKey } from '@api/Services/facetCacheKey'

const FACET_CACHE_TTL = 300
const FACET_CACHE_PREFIX = 'studyplan:facets:'

export class StudyPlanCacheService {
	/** Redis key of the facets for these filters. */
	public static buildFacetCacheKey(filters: StudyPlansFilter): string {
		return facetCacheKey(FACET_CACHE_PREFIX, filters)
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
