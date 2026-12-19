import { useI18n } from 'vue-i18n'
import { useAlertsStore } from '@web/stores/alerts.store'
import { useScheduleSlotsStore } from '@web/stores/schedule-slots.store'
import { useTimetableStore } from '@web/stores/timetable.store'

const UNDO_MS = 10_000

/** Runs a change that removes something from the timetable or the saved schedules, and offers to take it back. */
export function useTimetableUndo() {
	const { t } = useI18n()
	const alertsStore = useAlertsStore()
	const timetableStore = useTimetableStore()
	const slotsStore = useScheduleSlotsStore()

	function withUndo(title: string, change: () => void) {
		const units = [...timetableStore.selectedUnits]
		const schedules = slotsStore.snapshot()

		change()

		alertsStore.addAlert({
			type: 'info',
			title,
			timeout: UNDO_MS,
			buttons: [
				{
					label: t('common.undo'),
					action: () => {
						slotsStore.restore(schedules)
						timetableStore.loadUnits(units)
					}
				}
			]
		})
	}

	return { withUndo }
}
