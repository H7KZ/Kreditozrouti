<script setup lang="ts">
import type { SelectedCourseUnit } from '@web/types'
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useSeoMeta } from '@unhead/vue'
import axios from 'axios'
import analytics from '@web/analytics'
import AppHeader from '@web/components/common/AppHeader.vue'
import TimetableGrid from '@web/components/timetable/TimetableGrid.vue'
import { useTimetableUndo } from '@web/composables'
import { fetchShare } from '@web/services'
import { useAlertsStore, useScheduleSlotsStore, useTimetableStore } from '@web/stores'
import IconCopy from '~icons/lucide/copy'
import IconSave from '~icons/lucide/save'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const { withUndo } = useTimetableUndo()
const alertsStore = useAlertsStore()
const slotsStore = useScheduleSlotsStore()
const timetableStore = useTimetableStore()

const MAX_SLOTS = 5

const units = ref<SelectedCourseUnit[]>([])
const state = ref<'loading' | 'ready' | 'missing' | 'failed'>('loading')

const id = computed(() => (route.params as { id: string }).id)
const courses = computed(() => new Map(units.value.map(u => [u.courseId, u.ects ?? 0])))
const totalEcts = computed(() => [...courses.value.values()].reduce((sum, ects) => sum + ects, 0))

useSeoMeta({
	title: () => {
		if (state.value === 'loading') return t('pages.share.loading')
		if (state.value !== 'ready') return t(`pages.share.${state.value}Title`)
		return t('pages.share.tabTitle', courses.value.size)
	},
	// A link is meant for the people it was sent to, not for search results.
	robots: 'noindex'
})

async function load() {
	state.value = 'loading'
	try {
		units.value = (await fetchShare(id.value)) as SelectedCourseUnit[]
		state.value = 'ready'
		analytics.track('share_viewed', { unit_count: units.value.length })
	} catch (error) {
		state.value = axios.isAxiosError(error) && error.response?.status === 404 ? 'missing' : 'failed'
	}
}

watch(id, load, { immediate: true })

async function handleCopyLink() {
	try {
		await navigator.clipboard.writeText(window.location.href)
		alertsStore.addAlert({ type: 'success', title: t('pages.share.copied'), timeout: 3000 })
	} catch {
		alertsStore.addAlert({ type: 'info', title: t('components.timetable.TimetableGrid.shareReady'), description: window.location.href, timeout: 30_000 })
	}
}

function handleSave() {
	const current = timetableStore.selectedUnits
	const needsBackup = !slotsStore.activeSlotId && current.length > 0
	if (slotsStore.slots.length + (needsBackup ? 2 : 1) > MAX_SLOTS) {
		alertsStore.addAlert({ type: 'error', title: t('pages.share.slotsFull'), timeout: 6000 })
		return
	}

	const date = new Date().toLocaleDateString()
	withUndo(t(needsBackup ? 'pages.share.savedWithBackupAlert' : 'pages.share.savedAlert'), () => {
		slotsStore.setAside(`${t('pages.share.backupSlotName')} – ${date}`, current)
		slotsStore.saveCurrentAsSlot(`${t('pages.share.slotName')} – ${date}`, units.value)
		timetableStore.loadUnits(units.value)
	})
	analytics.track('share_forked')
	router.push('/courses')
}
</script>

<template>
	<div class="flex min-h-screen flex-col bg-(--insis-bg)">
		<AppHeader />

		<div v-if="state === 'loading'" class="flex flex-1 items-center justify-center gap-3 py-24 text-sm text-(--insis-text-2)" role="status">
			<span class="insis-spinner" aria-hidden="true" />
			{{ $t('pages.share.loading') }}
		</div>

		<main v-else-if="state === 'ready'" id="main-content" class="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
			<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 class="text-lg font-semibold text-(--insis-text)">{{ $t('pages.share.slotName') }}</h1>
					<p class="text-sm text-(--insis-text-2)">
						{{ $t('pages.share.courseCount', courses.size) }}
						<template v-if="totalEcts > 0"> · {{ $t('pages.share.ects', totalEcts) }}</template>
					</p>
				</div>
				<div class="flex flex-wrap gap-2">
					<button type="button" class="insis-btn insis-btn-secondary" @click="handleCopyLink">
						<IconCopy class="h-4 w-4" aria-hidden="true" />
						{{ $t('pages.share.copyButton') }}
					</button>
					<button type="button" class="insis-btn insis-btn-primary" @click="handleSave">
						<IconSave class="h-4 w-4" aria-hidden="true" />
						{{ $t('pages.share.saveButton') }}
					</button>
				</div>
			</div>

			<TimetableGrid :units="units" :show-share="false" :show-export="false" :enable-drag="false" :enable-course-modal="false" />
		</main>

		<main v-else id="main-content" class="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-24 text-center">
			<h1 class="text-lg font-semibold text-(--insis-text)">{{ $t(`pages.share.${state}Title`) }}</h1>
			<p class="max-w-sm text-sm text-(--insis-text-2)">{{ $t(`pages.share.${state}Description`) }}</p>
			<button v-if="state === 'failed'" type="button" class="insis-btn insis-btn-primary" @click="load">{{ $t('common.retry') }}</button>
			<RouterLink v-else to="/" class="insis-btn insis-btn-primary">{{ $t('pages.share.startOwn') }}</RouterLink>
		</main>
	</div>
</template>
