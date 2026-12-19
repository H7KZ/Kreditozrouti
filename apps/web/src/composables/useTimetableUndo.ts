import type { SelectedCourseUnit } from '@web/types'
import { watch } from 'vue'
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

	/** What the visitor has chosen and saved, without details the app fills in by itself. */
	function contents(): string {
		const slotIds = (units: SelectedCourseUnit[]) => units.map(unit => unit.slotId)
		return JSON.stringify([
			slotIds(timetableStore.selectedUnits),
			slotsStore.activeSlotId,
			slotsStore.slots.map(slot => [slot.id, slot.name, slotIds(slot.units)])
		])
	}

	function withUndo(title: string, change: () => void) {
		const units = [...timetableStore.selectedUnits]
		const schedules = slotsStore.snapshot()

		change()

		const alertId = alertsStore.addAlert({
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

		// Undo puts everything back as it was, so the next change ends the offer instead of being lost with it.
		const stop = watch(
			contents,
			() => {
				stop()
				alertsStore.removeAlert(alertId)
			},
			{ flush: 'sync' }
		)
	}

	return { withUndo }
}
