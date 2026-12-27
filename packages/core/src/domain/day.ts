import type { Day, WeekParity } from '@kreditozrouti/types'
import { DayValues } from '@kreditozrouti/types'

/** Keys kept by one {@link remember}. Dates come from requests too, so the memory must not grow with them. */
const MAX_REMEMBERED = 5000

/** Works out a pure function once per key. One search compares the same few hundred dates millions of times. */
export function remember<V>(compute: (key: string) => V): (key: string) => V {
	const known = new Map<string, V>()
	return key => {
		let value = known.get(key)
		if (value === undefined && !known.has(key)) {
			if (known.size >= MAX_REMEMBERED) known.clear()
			value = compute(key)
			known.set(key, value)
		}
		return value as V
	}
}

const dayOfDate = remember((dateStr): Day | null => {
	const date = parseDateString(dateStr)
	return date ? (DayValues[(date.getDay() + 6) % 7] ?? null) : null
})

/** Weekday of a DD.MM.YYYY date, or null when it is missing or unparseable. */
export function getDayFromDate(dateStr: string | null | undefined): Day | null {
	return dateStr ? dayOfDate(dateStr) : null
}

/** Parses a DD.MM.YYYY date, also without the leading zeros, to local midnight; null when unparseable. */
export function parseDateString(dateStr: string): Date | null {
	const [day = 0, month = 0, year = 0] = /^\d{1,2}\.\d{1,2}\.\d{4}$/.test(dateStr) ? dateStr.split('.').map(Number) : []
	const date = new Date(year, month - 1, day)
	// The 31st of a shorter month would silently become a day of the next one.
	return year > 0 && date.getMonth() === month - 1 && date.getDate() === day ? date : null
}

/** Sort comparator for DD.MM.YYYY dates; unparseable dates sort last. */
export function compareDateStrings(a: string, b: string): number {
	const dateA = parseDateString(a)
	const dateB = parseDateString(b)

	if (!dateA && !dateB) return 0
	if (!dateA) return 1
	if (!dateB) return -1

	return dateA.getTime() - dateB.getTime()
}

/** Parity of the ISO calendar week a date falls in. */
export function weekParity(date: Date): WeekParity {
	// ISO weeks belong to the year of their Thursday.
	const thursday = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
	thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7))
	const dayOfYear = (thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / 86_400_000
	return Math.floor(dayOfYear / 7) % 2 === 0 ? 'odd' : 'even'
}
