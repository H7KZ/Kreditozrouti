<script setup lang="ts">
import Alert from '@web/components/alert/Alert.vue'
import { useAlertsStore } from '@web/stores'

const alertsStore = useAlertsStore()
</script>

<template>
	<!-- Above the bottom navigation on phones; below dialogs, so a toast never covers one. -->
	<div
		v-if="alertsStore.alerts.length > 0"
		class="pointer-events-none fixed right-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 flex w-full max-w-sm flex-col gap-2 p-4 lg:bottom-0"
	>
		<Alert
			v-for="alert in alertsStore.alerts"
			:key="alert.id"
			class="pointer-events-auto"
			:type="alert.type"
			:title="alert.title"
			:description="alert.description"
			:buttons="alert.buttons"
			@close="alertsStore.removeAlert(alert.id)"
		/>
	</div>
</template>
