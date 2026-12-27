// @vitest-environment jsdom
import type { PersistedUIState } from '@web/types'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import { useUIStore } from '@web/stores/ui.store'
import { onStorageNotice } from '@web/utils/localstorage'

vi.mock('@web/analytics', () => ({ default: { track: vi.fn() } }))

const KEY = 'kreditozrouti:ui'
const stored = () => JSON.parse(localStorage.getItem(KEY)!) as PersistedUIState

const notices: string[] = []
onStorageNotice(notice => notices.push(notice))

function openTab() {
	setActivePinia(createPinia())
	const ui = useUIStore()
	ui.hydrate()
	return ui
}

function changeInOtherTab(change: Partial<PersistedUIState>) {
	localStorage.setItem(KEY, JSON.stringify({ ...stored(), ...change }))
	window.dispatchEvent(new StorageEvent('storage', { key: KEY }))
}

beforeEach(() => {
	localStorage.clear()
	notices.length = 0
	vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
})

it('keeps the theme chosen in another tab when this one changes its view', () => {
	const ui = openTab()
	ui.setViewMode('list')
	changeInOtherTab({ colorScheme: 'dark' })
	expect(document.documentElement.classList.contains('dark')).toBe(true)

	ui.setViewMode('timetable')
	expect(stored()).toMatchObject({ colorScheme: 'dark', viewMode: 'timetable' })
	expect(openTab().colorScheme).toBe('dark')
})

it('stays in its view when another tab opens a different one, and says nothing about it', () => {
	const ui = openTab()
	ui.setViewMode('optimizer')
	changeInOtherTab({ viewMode: 'list', colorScheme: 'light' })
	expect([ui.viewMode, ui.colorScheme]).toEqual(['optimizer', 'light'])
	expect(notices).toEqual([])
})
