/** Keys of everything the app keeps in the browser. The two without the common prefix are older than it. */
export const STORAGE_KEYS = {
	TIMETABLE: 'kreditozrouti:timetable',
	SCHEDULE_SLOTS: 'kreditozrouti:schedule-slots',
	WIZARD: 'kreditozrouti:wizard',
	UI: 'kreditozrouti:ui',
	OPTIMIZER_CONSTRAINTS: 'kreditozrouti:optimizer-constraints',
	OPTIMIZER_BASKET: 'kreditozrouti:optimizer:basket',
	FEEDBACK: 'kreditozrouti:feedback',
	GUIDE_SEEN: 'kreditozrouti:guide-seen',
	LOCALE: 'locale'
} as const

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS]
