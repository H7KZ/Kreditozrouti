import type { Alert, AlertOptions } from '@web/types'
import { ref } from 'vue'
import { defineStore } from 'pinia'

export const useAlertsStore = defineStore('alerts', () => {
	const alerts = ref<Alert[]>([])
	const timers = new Map<number, ReturnType<typeof setTimeout>>()
	let nextId = 1

	/** Shows an alert and returns its id for `removeAlert`. */
	function addAlert(options: AlertOptions): number {
		const id = nextId++
		alerts.value.push({ ...options, id })
		if (options.timeout) {
			timers.set(
				id,
				setTimeout(() => removeAlert(id), options.timeout)
			)
		}
		return id
	}

	function removeAlert(id: number) {
		clearTimeout(timers.get(id))
		timers.delete(id)
		alerts.value = alerts.value.filter(alert => alert.id !== id)
	}

	return { alerts, addAlert, removeAlert }
})
