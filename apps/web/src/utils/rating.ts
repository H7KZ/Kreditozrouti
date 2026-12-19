/** A Studolog score the way both the list and the filters show it, always with one decimal. */
export function formatRating(score: number, locale: string): string {
	return score.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}
