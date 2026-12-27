import type { CoursesFilter, CoursesResponseDTO } from '@kreditozrouti/types'
import { lookUpAnswer } from '@api/Services/answerCache'
import { facetCacheKey } from '@api/Services/facetCacheKey'

const FACET_CACHE_TTL = 300
const FACET_CACHE_PREFIX = 'course:facets:'

export class CourseCacheService {
	/** Redis key of the facets for these filters. */
	public static buildFacetCacheKey(filters: CoursesFilter): string {
		return facetCacheKey(FACET_CACHE_PREFIX, filters)
	}

	/** The facets for these filters from the cache; computed and stored when they are not there. */
	public static async facets(filters: CoursesFilter, compute: () => Promise<CoursesResponseDTO['facets']>): Promise<CoursesResponseDTO['facets']> {
		const cached = await lookUpAnswer(this.buildFacetCacheKey(filters))
		if (cached.json !== null) return JSON.parse(cached.json) as CoursesResponseDTO['facets']

		const facets = await compute()
		await cached.store(JSON.stringify(facets), FACET_CACHE_TTL)
		return facets
	}
}
