<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import AppDialog from '@web/components/common/AppDialog.vue'
import { STORAGE_KEYS } from '@web/constants/storage'
import { loadText, saveText } from '@web/utils/localstorage'

const { t, locale } = useI18n()

const isCzechBrowser = navigator.language.toLowerCase().startsWith('cs')
const alreadySeen = loadText(STORAGE_KEYS.GUIDE_SEEN) === '1'

const visible = ref(!isCzechBrowser && !alreadySeen)

watch(visible, open => {
	if (!open) saveText(STORAGE_KEYS.GUIDE_SEEN, '1')
})
</script>

<template>
	<AppDialog v-model:open="visible" :title="t('guide.onboardingModal.title')">
		<p class="text-sm text-(--insis-text-2)">{{ t('guide.onboardingModal.body') }}</p>
		<template #footer>
			<button type="button" class="insis-btn-secondary justify-center" @click="visible = false">{{ t('guide.onboardingModal.dismiss') }}</button>
			<RouterLink :to="`/docs/${locale}/getting-started`" class="insis-btn-primary justify-center" data-autofocus @click="visible = false">
				{{ t('guide.onboardingModal.readGuide') }}
			</RouterLink>
		</template>
	</AppDialog>
</template>
