/** Fields that choose the page of results. Facets count all results, so they do not depend on these. */
const PAGE_FIELDS: ReadonlySet<string> = new Set(['limit', 'offset', 'sort_by', 'sort_dir'])

/** The order of values in a list does not change what a filter matches, and neither does the order of keys. */
function normalize(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(item => JSON.stringify(normalize(item))).sort()
	if (value instanceof Date || typeof value !== 'object' || value === null) return value
	return Object.fromEntries(
		Object.entries(value)
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([key, item]) => [key, normalize(item)])
	)
}

/** Redis key of the facets of a search. It holds the whole filter, so a filter added later cannot be left out. */
export function facetCacheKey(prefix: string, filters: object): string {
	const relevant = Object.fromEntries(Object.entries(filters).filter(([field]) => !PAGE_FIELDS.has(field)))
	return `${prefix}${Buffer.from(JSON.stringify(normalize(relevant))).toString('base64')}`
}
