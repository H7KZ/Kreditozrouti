import { useI18n } from 'vue-i18n'
import { useShareTimetable } from '@web/composables/useShareTimetable'
import { useAlertsStore } from '@web/stores/alerts.store'
import { useTimetableStore } from '@web/stores/timetable.store'
import { onStorageNotice } from '@web/utils/localstorage'

const OTHER_TAB_MS = 10_000

/** Tells the student when their timetable is not being saved, could not be read, or was changed in another tab. */
export function useStorageNotices() {
	const { t } = useI18n()
	const alertsStore = useAlertsStore()
	const timetableStore = useTimetableStore()
	const { shareTimetable } = useShareTimetable()

	let unsavedAlert: number | null = null
	let otherTabAlert: number | null = null

	const isOpen = (id: number | null) => alertsStore.alerts.some(alert => alert.id === id)

	function showUnsaved(reason: 'blocked' | 'unsaved') {
		// Every change fails to save again; the message comes once, and again only for changes made after sharing.
		if (unsavedAlert !== null || timetableStore.selectedUnits.length === 0) return
		unsavedAlert = alertsStore.addAlert({
			type: 'error',
			title: t(`stores.storage.${reason}.title`),
			description: t(`stores.storage.${reason}.description`),
			buttons: [
				{
					label: t('components.timetable.TimetableGrid.share'),
					variant: 'primary',
					action: () => {
						unsavedAlert = null
						void shareTimetable(timetableStore.selectedUnits)
					}
				}
			]
		})
	}

	function hideUnsaved() {
		if (unsavedAlert !== null) alertsStore.removeAlert(unsavedAlert)
		unsavedAlert = null
	}

	function showOtherTab() {
		if (document.hidden) {
			document.addEventListener('visibilitychange', showOtherTab, { once: true })
			return
		}
		if (isOpen(otherTabAlert)) return
		otherTabAlert = alertsStore.addAlert({ type: 'info', title: t('stores.storage.otherTab'), timeout: OTHER_TAB_MS })
	}

	onStorageNotice(notice => {
		if (notice === 'saved') hideUnsaved()
		else if (notice === 'otherTab') showOtherTab()
		else if (notice === 'unreadable') alertsStore.addAlert({ type: 'warning', title: t('stores.storage.unreadable') })
		else showUnsaved(notice)
	})
}
