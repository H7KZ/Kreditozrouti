<script setup lang="ts">
import type { BugReportFailure } from '@web/services'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { BUG_REPORT_MAX_LENGTH } from '@kreditozrouti/types'
import { redactUrl } from '@web/analytics'
import AppDialog from '@web/components/common/AppDialog.vue'
import { sendBugReport } from '@web/services'
import { useAlertsStore } from '@web/stores'

const SUPPORT_EMAIL = 'support@kreditozrouti.cz'

const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const route = useRoute()
const alertsStore = useAlertsStore()

const message = ref('')
const sending = ref(false)
const failure = ref<BugReportFailure | null>(null)

const page = computed(() => redactUrl(route.path))
const canSend = computed(() => message.value.trim().length > 0 && !sending.value)

async function submit() {
	if (!canSend.value) return

	sending.value = true
	failure.value = await sendBugReport({ message: message.value.trim(), path: page.value })
	sending.value = false
	// On failure the dialog stays open with the text in it, so nothing has to be written twice.
	if (failure.value) return

	message.value = ''
	open.value = false
	alertsStore.addAlert({ type: 'success', title: t('bugReport.sentTitle'), description: t('bugReport.sentDescription'), timeout: 8000 })
}
</script>

<template>
	<AppDialog v-model:open="open" :title="t('bugReport.title')" :description="t('bugReport.description')">
		<form id="bug-report-form" @submit.prevent="submit">
			<label for="bug-report-message" class="insis-label">{{ t('bugReport.messageLabel') }}</label>
			<textarea
				id="bug-report-message"
				v-model="message"
				rows="6"
				required
				data-autofocus
				class="insis-input resize-y"
				:maxlength="BUG_REPORT_MAX_LENGTH"
				:placeholder="t('bugReport.messagePlaceholder')"
				aria-describedby="bug-report-hint"
			/>
			<div id="bug-report-hint" class="mt-1 flex items-start justify-between gap-4 text-xs text-(--insis-text-2)">
				<p>{{ t('bugReport.privacyHint', { page }) }}</p>
				<span class="shrink-0 tabular-nums">{{ message.length }}/{{ BUG_REPORT_MAX_LENGTH }}</span>
			</div>

			<div v-if="failure" class="insis-panel insis-panel-danger mt-3 mb-0" role="alert">
				<p>
					{{ t(`bugReport.errors.${failure}`) }}
					<a :href="`mailto:${SUPPORT_EMAIL}`" class="font-medium text-current underline">{{ SUPPORT_EMAIL }}</a>
				</p>
			</div>
		</form>

		<template #footer>
			<button type="button" class="insis-btn insis-btn-secondary justify-center" @click="open = false">{{ t('common.cancel') }}</button>
			<button type="submit" form="bug-report-form" class="insis-btn-primary justify-center" :disabled="!canSend">
				{{ sending ? t('bugReport.sending') : t('bugReport.send') }}
			</button>
		</template>
	</AppDialog>
</template>
