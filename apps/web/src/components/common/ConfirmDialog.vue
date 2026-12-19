<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import AppDialog from '@web/components/common/AppDialog.vue'

/** For a step that cannot be undone. Where an undo is possible, act at once and offer that instead. */
interface Props {
	title: string
	description: string
	confirmLabel: string
}

defineProps<Props>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ confirm: [] }>()

const { t } = useI18n()

function confirm() {
	open.value = false
	emit('confirm')
}
</script>

<template>
	<AppDialog v-model:open="open" :title="title" size="sm">
		<p class="text-sm text-(--insis-text-2)">{{ description }}</p>
		<template #footer>
			<button type="button" class="insis-btn insis-btn-secondary justify-center" data-autofocus @click="open = false">{{ t('common.cancel') }}</button>
			<button type="button" class="insis-btn insis-btn-danger justify-center" @click="confirm">{{ confirmLabel }}</button>
		</template>
	</AppDialog>
</template>
