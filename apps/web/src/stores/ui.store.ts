import type { ColorScheme, PersistedUIState, ViewMode } from '@web/types'
import { ref } from 'vue'
import { defineStore } from 'pinia'
import analytics from '@web/analytics'
import { STORAGE_KEYS } from '@web/constants/storage.ts'
import { loadFromStorage, saveToStorage } from '@web/utils/localstorage'

export const useUIStore = defineStore('ui', () => {
	const viewMode = ref<ViewMode>('list')
	const mobileFilterOpen = ref(false)
	const colorScheme = ref<ColorScheme>('system')

	const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

	function applyColorScheme() {
		const isDark = colorScheme.value === 'dark' || (colorScheme.value === 'system' && systemDark.matches)
		document.documentElement.classList.toggle('dark', isDark)
		document.documentElement.classList.toggle('light', !isDark)
		// The browser bar of a phone continues the page header.
		document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#1e1e1e' : '#ffffff')
	}

	function setColorScheme(scheme: ColorScheme) {
		colorScheme.value = scheme
		applyColorScheme()
		persist()
	}

	// Singleton store - listener lives for the app's lifetime, no cleanup needed
	systemDark.addEventListener('change', applyColorScheme)

	function persist() {
		saveToStorage<PersistedUIState>(STORAGE_KEYS.UI, { viewMode: viewMode.value, colorScheme: colorScheme.value })
	}

	function hydrate() {
		const state = loadFromStorage<PersistedUIState>(STORAGE_KEYS.UI)
		viewMode.value = state?.viewMode || 'list'
		colorScheme.value = state?.colorScheme ?? 'system'
		applyColorScheme()
	}

	function setViewMode(mode: ViewMode) {
		viewMode.value = mode
		if (mode === 'timetable') analytics.track('timetable_viewed')
		persist()
	}

	return {
		viewMode,
		mobileFilterOpen,
		colorScheme,
		hydrate,
		setColorScheme,
		setViewMode,
		switchToListView: () => setViewMode('list'),
		switchToTimetableView: () => setViewMode('timetable'),
		switchToOptimizerView: () => setViewMode('optimizer')
	}
})
