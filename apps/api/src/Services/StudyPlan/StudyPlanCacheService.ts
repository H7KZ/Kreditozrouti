import type { StudyPlansFilter, StudyPlansResponseDTO } from '@kreditozrouti/types'
import { readAnswer, storeAnswer } from '@api/Services/answerCache'
import { facetCacheKey } from '@api/Services/facetCacheKey'

const FACET_CACHE_TTL = 300
const FACET_CACHE_PREFIX = 'studyplan:facets:'

export class StudyPlanCacheService {
	/** Redis key of the facets for these filters. */
	public static buildFacetCacheKey(filters: StudyPlansFilter): string {
		return facetCacheKey(FACET_CACHE_PREFIX, filters)
	}

	/** Null when nothing is cached or Redis fails. */
	public static async readFacetsFromCache(key: string): Promise<StudyPlansResponseDTO['facets'] | null> {
		const cached = await readAnswer(key)
		return cached === null ? null : (JSON.parse(cached) as StudyPlansResponseDTO['facets'])
	}

	public static async writeFacetsToCache(key: string, facets: StudyPlansResponseDTO['facets']): Promise<void> {
		await storeAnswer(key, JSON.stringify(facets), FACET_CACHE_TTL)
	}
}
