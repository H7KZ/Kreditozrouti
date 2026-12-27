<script setup lang="ts">
import { computed, onMounted, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import analytics from '@web/analytics'
import Alerts from '@web/components/alert/Alerts.vue'
import AppFooter from '@web/components/common/AppFooter.vue'
import FeedbackPrompt from '@web/components/common/FeedbackPrompt.vue'
import OnboardingModal from '@web/components/common/OnboardingModal.vue'
import ScreenReaderAnnouncer from '@web/components/common/ScreenReaderAnnouncer.vue'
import { useStorageNotices } from '@web/composables/useStorageNotices'

const { t, locale } = useI18n()
const route = useRoute()
useStorageNotices()

// Screen readers choose the voice by it, and browsers whether to offer a translation.
watchEffect(() => (document.documentElement.lang = locale.value))

onMounted(() => {
	analytics.init()
})

const isPlanner = computed(() => route.path === '/courses')
</script>

<template>
	<div class="flex min-h-screen flex-col">
		<ScreenReaderAnnouncer />
		<a
			href="#main-content"
			class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-(--insis-surface) focus:px-4 focus:py-2 focus:text-(--insis-link) focus:shadow-lg focus:outline-none"
		>
			{{ t('common.skipToContent') }}
		</a>
		<OnboardingModal />
		<FeedbackPrompt />
		<!-- The planner sets its own height, which growing to fill this column would override. -->
		<RouterView :class="isPlanner ? 'flex-none' : 'flex-1'" />
		<!-- The planner fills the screen and scrolls inside; its menu holds the footer links. -->
		<AppFooter v-if="!isPlanner" />
		<Alerts />
	</div>
</template>
