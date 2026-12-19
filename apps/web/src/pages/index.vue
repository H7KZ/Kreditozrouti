<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useSeoMeta } from '@unhead/vue'
import AppHeader from '@web/components/common/AppHeader.vue'
import StudyPlanWizard from '@web/components/wizard/StudyPlanWizard.vue'
import { useWizardDataStore, useWizardStore } from '@web/stores'

const { t } = useI18n()
const router = useRouter()
const wizardStore = useWizardStore()
const wizardDataStore = useWizardDataStore()

useSeoMeta({
	title: () => `${t('pages.index.title')} – ${t('pages.index.subtitle')}`,
	description: () => t('pages.index.description'),
	ogTitle: () => `${t('pages.index.title')} – ${t('pages.index.subtitle')}`,
	ogDescription: () => t('pages.index.description')
})

watch(
	() => wizardStore.completed,
	completed => {
		if (completed) {
			router.push('/courses')
		}
	},
	{ immediate: true }
)

onMounted(() => {
	if (wizardDataStore.facultyFacets.length === 0) {
		wizardDataStore.loadInitialFacets()
	}
})
</script>

<template>
	<div class="flex min-h-screen flex-col bg-(--insis-bg)">
		<AppHeader />

		<!-- Main Content -->
		<main id="main-content" class="flex flex-1 items-start justify-center px-3 py-6 sm:px-6 sm:py-10">
			<div class="w-full max-w-[800px] rounded-lg border border-(--insis-border) bg-(--insis-surface) p-4 shadow-(--insis-shadow) sm:p-8">
				<!-- Wizard Component -->
				<StudyPlanWizard />

				<!-- How it works -->
				<div class="mt-6 rounded border border-(--insis-border) bg-(--insis-surface-2) p-4">
					<h2 class="mb-2 text-sm font-semibold text-(--insis-text)">{{ $t('pages.index.howItWorks') }}</h2>
					<ol class="list-decimal space-y-1 pl-4 text-xs text-(--insis-text-2)">
						<li v-for="step in 5" :key="step">{{ $t(`pages.index.step${step}`) }}</li>
					</ol>
				</div>
			</div>
		</main>
	</div>
</template>
