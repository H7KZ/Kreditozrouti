import type { Day } from '@kreditozrouti/types'

/** A table without the names every object inherits, such as "constructor": filters look up whatever a visitor sends. */
const lookup = <K extends string, V>(entries: Record<K, V>): Record<K, V> => Object.assign(Object.create(null) as Record<K, V>, entries)

const inverse = <V extends string>(table: Record<string, V>): Record<V, string> =>
	lookup(Object.fromEntries(Object.entries(table).map(([raw, key]) => [key, raw])) as Record<V, string>)

/** Maps the Czech weekday labels used by InSIS to internal weekday codes. */
export const INSIS_DAY_NORM: Record<string, Day> = lookup({
	Pondělí: 'monday',
	Úterý: 'tuesday',
	Středa: 'wednesday',
	Čtvrtek: 'thursday',
	Pátek: 'friday',
	Sobota: 'saturday',
	Neděle: 'sunday'
})

/** Inverse of INSIS_DAY_NORM: internal weekday code to the InSIS label, used when a filter must match stored labels. */
export const INSIS_DAY_DENORM: Record<Day, string> = inverse(INSIS_DAY_NORM)

/** iCalendar BYDAY code and JavaScript getDay() index (Sunday = 0) for each internal weekday code. */
export const DAY_ICAL_MAP: Record<Day, { byday: string; jsDay: number }> = {
	monday: { byday: 'MO', jsDay: 1 },
	tuesday: { byday: 'TU', jsDay: 2 },
	wednesday: { byday: 'WE', jsDay: 3 },
	thursday: { byday: 'TH', jsDay: 4 },
	friday: { byday: 'FR', jsDay: 5 },
	saturday: { byday: 'SA', jsDay: 6 },
	sunday: { byday: 'SU', jsDay: 0 }
}

/** Maps InSIS mode-of-delivery labels (Czech) to internal codes. Keys are matched against the text before the first semicolon. */
export const MODE_OF_DELIVERY_NORM: Record<string, string> = lookup({
	prezenční: 'in_person',
	kombinovaná: 'combined',
	distanční: 'distance',
	'konzultační při semestrální výuce': 'consultative',
	'konzultační pro distanční (kombinované) programy': 'consultative_distance',
	mimosemestr: 'extra_semester',
	žádná: 'none'
})

/** Maps InSIS study level labels (Czech) to internal codes. Both spellings of MBA map to the same code. */
export const LEVEL_NORM: Record<string, string> = lookup({
	bakalářský: 'bachelor',
	'magisterský navazující': 'master',
	doktorský: 'doctoral',
	mba: 'mba',
	MBA: 'mba',
	kurz: 'course',
	'celoživotní vzdělávání': 'lifelong_learning',
	'zahraniční studenti': 'international_students',
	magisterský: 'master_undivided'
})

/**
 * Level codes of a stored value. InSIS can name several levels with the year of study in one text, like
 * "bakalářský: 3; magisterský navazující". An unknown label is kept as it is.
 */
export function splitLevels(raw: string | null | undefined): string[] {
	const labels = (raw ?? '').split(';').map(part => (part.split(':')[0] ?? '').trim())
	return labels.filter(Boolean).map(label => LEVEL_NORM[label] ?? label)
}

/** Inverse of LEVEL_NORM for building InSIS-side filter values. Where two labels share a code, the later key wins ("MBA"). */
export const LEVEL_DENORM: Record<string, string> = inverse(LEVEL_NORM)

/** Maps InSIS course language names (Czech) to internal language codes. */
export const LANGUAGE_NORM: Record<string, string> = lookup({
	čeština: 'czech',
	angličtina: 'english',
	němčina: 'german',
	španělština: 'spanish',
	francouzština: 'french',
	ruština: 'russian',
	italština: 'italian',
	čínština: 'chinese',
	švédština: 'swedish',
	portugalština: 'portuguese'
})

/** Inverse of LANGUAGE_NORM for building InSIS-side filter values. */
export const LANGUAGE_DENORM: Record<string, string> = inverse(LANGUAGE_NORM)

/** Maps InSIS completion mode labels (exam, credit, defense in Czech) to internal codes. */
export const MODE_OF_COMPLETION_NORM: Record<string, string> = lookup({
	zkouška: 'exam',
	zápočet: 'credit',
	obhajoba: 'defense'
})

/** Filter and facet value for courses whose completion InSIS does not state. */
export const COMPLETION_NOT_STATED = 'not_stated'

/** Inverse of MODE_OF_COMPLETION_NORM for building InSIS-side filter values. */
export const MODE_OF_COMPLETION_DENORM: Record<string, string> = inverse(MODE_OF_COMPLETION_NORM)
