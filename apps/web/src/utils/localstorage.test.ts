// @vitest-environment jsdom
import type { PersistedFeedbackState, PersistedScheduleSlotsState, PersistedTimetableState, PersistedUIState, PersistedWizardState } from '@web/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEYS } from '@web/constants/storage'

const { TIMETABLE, SCHEDULE_SLOTS, WIZARD, UI, FEEDBACK, OPTIMIZER_BASKET, LOCALE } = STORAGE_KEYS

const unit = (overrides: Record<string, unknown> = {}) => ({
	courseId: 1,
	courseIdent: '4IT101',
	courseTitle: 'Java',
	courseTitleCs: 'Java',
	courseTitleEn: 'Java',
	unitId: 10,
	unitType: 'lecture',
	slotId: 100,
	day: 'monday',
	timeFrom: 555,
	timeTo: 645,
	...overrides
})

// The module remembers what this tab last saw, so each test opens a new tab.
let storage: typeof import('./localstorage')
let notices: string[]

beforeEach(async () => {
	vi.restoreAllMocks()
	localStorage.clear()
	vi.resetModules()
	storage = await import('./localstorage')
	notices = []
	storage.onStorageNotice(notice => notices.push(notice))
})

const put = (key: string, value: unknown) => localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value))

function blockStorage() {
	const refuse = () => {
		throw new DOMException('Access is denied', 'SecurityError')
	}
	vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse)
	vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse)
}

function fillStorage() {
	return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
		throw new DOMException('Full', 'QuotaExceededError')
	})
}

/** Writes like another tab does: the value changes and this tab is told. */
function writeInOtherTab(key: string, value: unknown) {
	put(key, value)
	window.dispatchEvent(new StorageEvent('storage', { key }))
}

describe('a browser that does not keep data', () => {
	it('serves values from memory when storage is blocked', () => {
		blockStorage()
		expect(storage.loadFromStorage(TIMETABLE)).toBeNull()
		expect(storage.loadText(LOCALE)).toBeNull()

		expect(storage.saveToStorage(TIMETABLE, { selectedUnits: [unit()] })).toBe(false)
		expect(storage.saveText(LOCALE, 'en')).toBe(false)
		expect(storage.loadFromStorage<PersistedTimetableState>(TIMETABLE)?.selectedUnits).toHaveLength(1)
		expect(storage.loadText(LOCALE)).toBe('en')
		expect(notices).toEqual(['blocked'])
	})

	it('reports a full storage and tells when everything is saved again', () => {
		const full = fillStorage()
		expect(storage.saveToStorage(TIMETABLE, { selectedUnits: [unit()] })).toBe(false)
		expect(storage.saveToStorage(SCHEDULE_SLOTS, { slots: [], activeSlotId: null })).toBe(false)
		full.mockRestore()

		expect(storage.saveToStorage(TIMETABLE, { selectedUnits: [unit()] })).toBe(true)
		expect(notices).toEqual(['unsaved', 'unsaved'])
		storage.saveToStorage(SCHEDULE_SLOTS, { slots: [], activeSlotId: null })
		expect(notices.at(-1)).toBe('saved')
	})

	it('does not alarm the student about a lost preference', () => {
		fillStorage()
		expect(storage.saveToStorage(UI, { viewMode: 'list', colorScheme: 'dark' })).toBe(false)
		expect(notices).toEqual([])
	})
})

describe('damaged values', () => {
	it.each([
		['not JSON', '{"selectedUnits":['],
		['another type', { selectedUnits: {} }],
		['a plain list', [unit()]],
		['no list', {}]
	])('open as an empty timetable and are kept aside: %s', (_, value) => {
		put(TIMETABLE, value)
		const state = storage.loadFromStorage<PersistedTimetableState>(TIMETABLE)
		expect(state?.selectedUnits ?? []).toEqual([])
		expect(localStorage.getItem(`${TIMETABLE}:broken`)).toBe(localStorage.getItem(TIMETABLE))
		expect(notices).toEqual(['unreadable'])
	})

	it.each([
		['null', null],
		['empty', {}],
		['an unknown day', unit({ day: 'Mon' })],
		['no times', unit({ timeFrom: undefined, timeTo: undefined })],
		['times as text', unit({ timeFrom: '09:15', timeTo: '10:45' })],
		['an unknown kind', unit({ unitType: 'lab' })]
	])('lose only the class that cannot be shown: %s', (_, broken) => {
		put(TIMETABLE, { selectedUnits: [unit(), broken, unit({ slotId: 101 })] })
		expect(storage.loadFromStorage<PersistedTimetableState>(TIMETABLE)?.selectedUnits.map(u => u.slotId)).toEqual([100, 101])
		expect(localStorage.getItem(`${TIMETABLE}:broken`)).toContain('100')
	})

	it('are not confused with classes that InSIS lists without a day and a time, or with old copies', () => {
		put(TIMETABLE, {
			selectedUnits: [
				unit({ day: undefined, timeFrom: null, timeTo: null }),
				unit({ slotId: 101, day: 'Pondělí', period: null }),
				unit({ slotId: 102, day: undefined, date: '15.03.2027', snapshotAvailableTypes: 'lecture' })
			]
		})
		const units = storage.loadFromStorage<PersistedTimetableState>(TIMETABLE)!.selectedUnits
		expect(units.map(u => [u.slotId, u.day, u.period, u.snapshotAvailableTypes])).toEqual([
			[100, undefined, undefined, undefined],
			[101, 'monday', undefined, undefined],
			[102, undefined, undefined, undefined]
		])
		expect(notices).toEqual([])
	})

	it('cost one saved timetable, not all of them', () => {
		const good = { id: 'a', name: 'A', units: [unit()], createdAt: 1, updatedAt: 1 }
		put(SCHEDULE_SLOTS, { slots: [null, { id: 'b', name: 'B' }, good, { ...good, id: 'c', units: [null, unit()] }], activeSlotId: 'b' })
		const state = storage.loadFromStorage<PersistedScheduleSlotsState>(SCHEDULE_SLOTS)!
		expect(state.slots.map(slot => [slot.id, slot.units.length])).toEqual([
			['a', 1],
			['c', 1]
		])
		expect(state.activeSlotId).toBeNull()
	})

	it('of other keys fall back to something that opens', () => {
		put(WIZARD, { selectedStudyPlans: [null], completed: true, completedCourseIdents: '4IT101' })
		expect(storage.loadFromStorage<PersistedWizardState>(WIZARD)).toMatchObject({ facultyId: null, completed: false, completedCourseIdents: [] })
		put(UI, { viewMode: 'agenda', colorScheme: 7 })
		expect(storage.loadFromStorage<PersistedUIState>(UI)).toEqual({ viewMode: 'list', colorScheme: 'system' })
		put(FEEDBACK, { visitDays: null })
		expect(storage.loadFromStorage<PersistedFeedbackState>(FEEDBACK)?.visitDays).toEqual([])
		put(OPTIMIZER_BASKET, ['a', null, 5])
		expect(storage.loadFromStorage<number[]>(OPTIMIZER_BASKET)).toEqual([5])
	})

	it('read a plan from the time when there could be only one', () => {
		put(WIZARD, { facultyId: 'FIS', year: 2024, studyPlanId: 554, studyPlanIdent: 'B-AIN1', studyPlanTitle: 'AI', completed: true })
		expect(storage.loadFromStorage<PersistedWizardState>(WIZARD)).toMatchObject({ completed: true, selectedStudyPlans: [{ id: 554, ident: 'B-AIN1' }] })
	})
})

describe('a value of a newer version', () => {
	const newer = JSON.stringify({ version: 99, plans: [{ units: [] }] })

	it('is never overwritten', () => {
		put(TIMETABLE, newer)
		expect(storage.loadFromStorage(TIMETABLE)).toBeNull()
		expect(storage.saveToStorage(TIMETABLE, { selectedUnits: [unit()] })).toBe(false)
		expect(localStorage.getItem(TIMETABLE)).toBe(newer)
		expect(storage.loadFromStorage<PersistedTimetableState>(TIMETABLE)?.selectedUnits).toHaveLength(1)
		expect(notices).toEqual(['unsaved'])
	})

	it('is noticed also when another tab wrote it after this one had started', () => {
		storage.saveToStorage(TIMETABLE, { selectedUnits: [] })
		put(TIMETABLE, newer)
		expect(storage.saveToStorage(TIMETABLE, { selectedUnits: [unit()] })).toBe(false)
		expect(localStorage.getItem(TIMETABLE)).toBe(newer)
	})
})

describe('two tabs', () => {
	let load: ReturnType<typeof vi.fn<() => boolean>>

	beforeEach(() => {
		const tab = storage
		load = vi.fn(() => {
			tab.loadFromStorage(TIMETABLE)
			return true
		})
		storage.saveToStorage(TIMETABLE, { selectedUnits: [] })
		storage.watchStorage(TIMETABLE, load)
	})

	it('load what the other one wrote, once', () => {
		writeInOtherTab(TIMETABLE, { version: 1, selectedUnits: [unit()] })
		window.dispatchEvent(new StorageEvent('storage', { key: TIMETABLE }))
		expect(load).toHaveBeenCalledTimes(1)
		expect(notices).toEqual(['otherTab'])
	})

	it('catch up after a sleep in which no event came', () => {
		put(TIMETABLE, { version: 1, selectedUnits: [unit()] })
		document.dispatchEvent(new Event('visibilitychange'))
		expect(load).toHaveBeenCalledTimes(1)
	})

	it('catch up when the browser brings a page back from its cache', () => {
		put(TIMETABLE, { version: 1, selectedUnits: [unit()] })
		window.dispatchEvent(new Event('pageshow'))
		expect(load).toHaveBeenCalledTimes(1)
		expect(notices).toEqual(['otherTab'])
	})

	it('keep changes that could not be saved', () => {
		const full = fillStorage()
		storage.saveToStorage(TIMETABLE, { selectedUnits: [unit()] })
		full.mockRestore()
		writeInOtherTab(TIMETABLE, { version: 1, selectedUnits: [] })
		expect(load).not.toHaveBeenCalled()
	})

	it('keep what is on the screen when the site data are wiped', () => {
		localStorage.clear()
		window.dispatchEvent(new StorageEvent('storage', { key: null }))
		document.dispatchEvent(new Event('visibilitychange'))
		expect(load).not.toHaveBeenCalled()
	})
})
