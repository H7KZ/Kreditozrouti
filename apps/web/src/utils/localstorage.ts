import type { StorageKey } from '@web/constants/storage.ts'
import { STORAGE_KEYS } from '@web/constants/storage.ts'
import { readStored } from '@web/utils/storedShapes'

/** Raise it when a stored shape changes so that this code could not read it. */
const VERSION = 1

/** `saved` follows an earlier `blocked` or `unsaved`, once nothing of the student's work waits in memory. */
export type StorageNotice = 'blocked' | 'unsaved' | 'saved' | 'unreadable' | 'otherTab'

/** Losing one of these costs the student work; losing any other only a preference. */
const WORK_KEYS: readonly string[] = [STORAGE_KEYS.TIMETABLE, STORAGE_KEYS.SCHEDULE_SLOTS]

/** Values the browser did not take. They live until the page is closed. */
const unsaved = new Map<string, string>()
/** What this tab last read or wrote. Anything else in the storage was written by another tab. */
const known = new Map<string, string | null>()
/** Keys that hold a value of a newer version of the app, which must stay as it is. */
const newer = new Set<string>()

const watched = new Map<string, () => boolean>()
const waiting = new Set<StorageNotice>()
let listener: ((notice: StorageNotice) => void) | null = null

function notify(notice: StorageNotice) {
	if (listener) listener(notice)
	else waiting.add(notice)
}

/** Passes on what the student should know about their data, including what happened before anyone listened. */
export function onStorageNotice(listen: (notice: StorageNotice) => void) {
	listener = listen
	for (const notice of waiting) listen(notice)
	waiting.clear()
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parse(text: string): unknown {
	try {
		return JSON.parse(text)
	} catch {
		return undefined
	}
}

const isNewer = (value: unknown) => isObject(value) && typeof value.version === 'number' && value.version > VERSION

function isBlocked(): boolean {
	try {
		localStorage.getItem(STORAGE_KEYS.UI)
		return false
	} catch {
		return true
	}
}

/** Text under a key, or null. For plain values such as the language; everything else goes through `loadFromStorage`. */
export function loadText(key: StorageKey): string | null {
	const text = unsaved.get(key)
	if (text !== undefined) return text
	try {
		return localStorage.getItem(key)
	} catch {
		return null
	}
}

/** Returns whether the browser kept it. When it did not, the value lasts until the page is closed. */
export function saveText(key: StorageKey, text: string): boolean {
	try {
		localStorage.setItem(key, text)
	} catch {
		unsaved.set(key, text)
		return false
	}
	known.set(key, text)
	unsaved.delete(key)
	return true
}

/** Like `saveText`, for a value that `loadFromStorage` reads. */
export function saveToStorage<T>(key: StorageKey, state: T): boolean {
	const text = JSON.stringify(isObject(state) ? { version: VERSION, ...state } : state)
	const wasUnsaved = unsaved.has(key)

	const stored = unsaved.has(key) ? undefined : loadText(key)
	if (stored && stored !== known.get(key) && isNewer(parse(stored))) newer.add(key)

	if (newer.has(key)) unsaved.set(key, text)
	else if (saveText(key, text)) {
		if (wasUnsaved && !WORK_KEYS.some(workKey => unsaved.has(workKey))) notify('saved')
		return true
	}

	if (WORK_KEYS.includes(key)) notify(isBlocked() ? 'blocked' : 'unsaved')
	return false
}

/** The value under a key without its damaged parts, or null when there is none that this version can read. */
export function loadFromStorage<T>(key: StorageKey): T | null {
	const text = loadText(key)
	if (!unsaved.has(key)) known.set(key, text)
	if (!text) return null

	const value = parse(text)
	if (value === null) return null
	if (isNewer(value)) {
		newer.add(key)
		return null
	}
	newer.delete(key)

	const { state, isDamaged } = readStored(key, value)
	if (isDamaged) {
		keepBroken(key, text)
		if (WORK_KEYS.includes(key)) notify('unreadable')
	}
	return state as T | null
}

/** The next save overwrites the damaged value, and this copy may be the only way to get a lost timetable back. */
function keepBroken(key: StorageKey, text: string) {
	try {
		localStorage.setItem(`${key}:broken`, text)
	} catch {
		console.error(`No room to keep the damaged value of ${key}`)
	}
}

/**
 * Calls `load` when another tab has written the key. `load` returns whether the student can see a difference; it must not
 * save, or two tabs would answer each other forever.
 */
export function watchStorage(key: StorageKey, load: () => boolean) {
	if (watched.size === 0) {
		window.addEventListener('storage', event => takeOver(event.key))
		// A phone does not deliver the event to a tab it has put to sleep.
		const takeOverAll = () => watched.forEach((_, watchedKey) => takeOver(watchedKey))
		window.addEventListener('pageshow', takeOverAll)
		document.addEventListener('visibilitychange', () => document.hidden || takeOverAll())
	}
	watched.set(key, load)
}

function takeOver(key: string | null) {
	const load = key === null ? undefined : watched.get(key)
	// Work that exists only in this tab wins over what is stored.
	if (!load || unsaved.has(key!)) return
	const text = loadText(key as StorageKey)
	// The app never removes a key, so a missing one means that someone wiped the site data. What is on the screen stays.
	if (text === null || text === known.get(key!)) return
	if (load()) notify('otherTab')
}
