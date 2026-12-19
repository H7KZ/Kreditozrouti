import type { FacetItem } from '@kreditozrouti/types'
import { ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { useFacetFiltering } from './useFacetFiltering'

const FACETS: FacetItem[] = [
	{ value: 'a', count: 1 },
	{ value: 'b', count: 3 },
	{ value: 'c', count: 2 }
]

function shown(selected: string[], options: Parameters<typeof useFacetFiltering>[2]) {
	const { filterBySearch, getVisibleFacets } = useFacetFiltering(ref(FACETS), ref(selected), options)
	return getVisibleFacets(filterBySearch(facet => String(facet.value))).value.map(facet => facet.value)
}

describe('useFacetFiltering', () => {
	it('shows selected values first, then the most frequent ones, up to the limit', () => {
		expect(shown(['a'], { maxVisible: 2 })).toEqual(['a', 'b'])
	})

	it('keeps a scale in its own order and whole, also with a value selected', () => {
		expect(shown(['c'], { maxVisible: 2, ordered: true })).toEqual(['a', 'b', 'c'])
	})
})
