import type { CoursesFilter, CoursesResponseDTO } from '@kreditozrouti/types'
import { redis } from '@api/clients'
import { facetCacheKey } from '@api/Services/facetCacheKey'

const FACET_CACHE_TTL = 300
const FACET_CACHE_PREFIX = 'course:facets:'

export class CourseCacheService {
	/** Redis key of the facets for these filters. */
	public static buildFacetCacheKey(filters: CoursesFilter): string {
		return facetCacheKey(FACET_CACHE_PREFIX, filters)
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
