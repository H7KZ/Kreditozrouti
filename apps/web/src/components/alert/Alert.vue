<script setup lang="ts">
import type { Alert, AlertButton } from '@web/types'
import { computed } from 'vue'
import IconAlertTriangle from '~icons/lucide/alert-triangle'
import IconCheckCircle from '~icons/lucide/check-circle'
import IconInfo from '~icons/lucide/info'
import IconX from '~icons/lucide/x'
import IconXCircle from '~icons/lucide/x-circle'

const props = defineProps<Omit<Alert, 'id' | 'timeout'>>()

const emit = defineEmits<{ close: [] }>()

function handleButtonClick(button: AlertButton) {
	button.action()
	emit('close')
}

const alertStyles = {
	info: {
		panel: 'insis-panel-info',
		icon: 'text-(--insis-info)',
		title: 'text-(--insis-info)'
	},
	success: {
		panel: 'insis-panel-success',
		icon: 'text-(--insis-success)',
		title: 'text-(--insis-success)'
	},
	warning: {
		panel: 'insis-panel-warning',
		icon: 'text-(--insis-warning)',
		title: 'text-(--insis-text)'
	},
	error: {
		panel: 'insis-panel-danger',
		icon: 'text-(--insis-danger)',
		title: 'text-(--insis-danger)'
	}
}

const style = computed(() => alertStyles[props.type])
</script>

<template>
	<div :class="['insis-alert', style.panel]" :role="type === 'error' ? 'alert' : 'status'">
		<div class="flex w-full justify-between gap-3">
			<!-- Icon section: Displays appropriate icon based on alert type -->
			<div :class="['shrink-0 text-lg', style.icon]">
				<IconInfo v-if="type === 'info'" class="h-5 w-5" aria-hidden="true" />
				<IconCheckCircle v-else-if="type === 'success'" class="h-5 w-5" aria-hidden="true" />
				<IconAlertTriangle v-else-if="type === 'warning'" class="h-5 w-5" aria-hidden="true" />
				<IconXCircle v-else-if="type === 'error'" class="h-5 w-5" aria-hidden="true" />
			</div>

			<!-- Content section: Title, description, and action buttons -->
			<div class="min-w-0 flex-1">
				<!-- Alert title with type-specific styling -->
				<p v-if="title" :class="['text-sm font-medium', style.title]">
					{{ title }}
				</p>
				<!-- Alert description with secondary text styling -->
				<p v-if="description" class="mt-1 text-sm text-(--insis-text-2)">
					{{ description }}
				</p>

				<!-- Action buttons: Rendered dynamically with variant-based styling -->
				<div v-if="buttons && buttons.length > 0" class="mt-3 flex flex-wrap gap-2">
					<button
						v-for="(button, idx) in buttons"
						:key="idx"
						type="button"
						:class="[
							'insis-btn h-8',
							button.variant === 'primary' ? 'insis-btn-primary' : button.variant === 'danger' ? 'insis-btn-danger' : 'insis-btn-secondary'
						]"
						@click="handleButtonClick(button)"
					>
						{{ button.label }}
					</button>
				</div>
			</div>

			<!-- Close button -->
			<button type="button" class="insis-icon-btn -mt-1 -mr-1 shrink-0" :aria-label="$t('common.close')" @click="emit('close')">
				<IconX class="h-4 w-4" aria-hidden="true" />
			</button>
		</div>
	</div>
</template>

<style scoped>
@reference 'tailwindcss';

.insis-alert {
	@apply rounded p-3;
	border: 1px solid var(--insis-panel-border);
	border-left-width: 4px; /* Thicker left border for visual emphasis */
	background-color: var(--insis-surface);
	box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
}

.insis-panel-info {
	border-left-color: var(--insis-info);
	background-color: var(--insis-info-bg);
}

.insis-panel-success {
	border-left-color: var(--insis-success);
	background-color: var(--insis-success-light);
}

.insis-panel-warning {
	border-left-color: var(--insis-warning);
	background-color: var(--insis-warning-bg);
}

.insis-panel-danger {
	border-left-color: var(--insis-danger);
	background-color: var(--insis-danger-bg);
}
</style>
