import type { CoursesFilter, CoursesResponseDTO } from '@kreditozrouti/types'
import { readAnswer, storeAnswer } from '@api/Services/answerCache'
import { facetCacheKey } from '@api/Services/facetCacheKey'

const FACET_CACHE_TTL = 300
const FACET_CACHE_PREFIX = 'course:facets:'

export class CourseCacheService {
	/** Redis key of the facets for these filters. */
	public static buildFacetCacheKey(filters: CoursesFilter): string {
		return facetCacheKey(FACET_CACHE_PREFIX, filters)
	}

	/** Null when nothing is cached or Redis fails. */
	public static async readFacetsFromCache(key: string): Promise<CoursesResponseDTO['facets'] | null> {
		const cached = await readAnswer(key)
		return cached === null ? null : (JSON.parse(cached) as CoursesResponseDTO['facets'])
	}

	public static async writeFacetsToCache(key: string, facets: CoursesResponseDTO['facets']): Promise<void> {
		await storeAnswer(key, JSON.stringify(facets), FACET_CACHE_TTL)
	}
}
