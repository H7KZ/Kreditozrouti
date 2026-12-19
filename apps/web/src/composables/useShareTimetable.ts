import type { SelectedCourseUnit } from '@web/types'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import analytics from '@web/analytics'
import { createShare } from '@web/services'
import { useAlertsStore } from '@web/stores'

/** Saves a timetable under a public link and copies the link, or shows it when the browser refuses the clipboard. */
export function useShareTimetable() {
	const { t } = useI18n()
	const alertsStore = useAlertsStore()
	const sharing = ref(false)

	async function shareTimetable(units: SelectedCourseUnit[]) {
		if (sharing.value || units.length === 0) return
		sharing.value = true

		try {
			const url = `${window.location.origin}/s/${await createShare(units)}`
			analytics.track('share_created', { unit_count: units.length })
			try {
				await navigator.clipboard.writeText(url)
				alertsStore.addAlert({ type: 'success', title: t('components.timetable.TimetableGrid.shareCopied'), timeout: 4000 })
			} catch {
				alertsStore.addAlert({ type: 'info', title: t('components.timetable.TimetableGrid.shareReady'), description: url, timeout: 30_000 })
			}
		} catch {
			// The API client has already shown what went wrong.
		} finally {
			sharing.value = false
		}
	}

	return { sharing, shareTimetable }
}
