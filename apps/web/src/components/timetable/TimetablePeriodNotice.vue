<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCourseLabels, useTimetablePeriod, useTimetableUndo } from '@web/composables'
import { useFiltersStore, useScheduleSlotsStore, useTimetableStore } from '@web/stores'
import IconInfo from '~icons/lucide/info'

/** Shown when the timetable still holds courses of another semester, so they do not block times or mix into a new plan. */

const { t } = useI18n()
const { getPeriodLabel } = useCourseLabels()
const { withUndo } = useTimetableUndo()
const { otherPeriod } = useTimetablePeriod()
const filtersStore = useFiltersStore()
const slotsStore = useScheduleSlotsStore()
const timetableStore = useTimetableStore()

const dismissedFor = ref('')
const key = computed(() => (otherPeriod.value ? `${getPeriodLabel(otherPeriod.value)}>${filtersStore.period?.year}${filtersStore.period?.semester}` : ''))
const isVisible = computed(() => otherPeriod.value !== null && dismissedFor.value !== key.value)
const canKeep = computed(() => slotsStore.activeSlotId !== null || slotsStore.canSaveMoreSlots)

function startNew() {
	const name = otherPeriod.value ? getPeriodLabel(otherPeriod.value) : ''
	withUndo(
		canKeep.value ? t('components.timetable.PeriodNotice.savedAs', { name: slotsStore.activeSlot?.name ?? name }) : t('pages.courses.timetableCleared'),
		() => {
			if (canKeep.value) slotsStore.setAside(name, timetableStore.selectedUnits)
			timetableStore.clearAll()
		}
	)
}
</script>

<template>
	<div
		v-if="isVisible && otherPeriod"
		class="mb-4 flex flex-col gap-3 rounded border border-(--insis-border) bg-(--insis-info-bg) p-3 text-sm sm:flex-row sm:items-center"
		role="status"
	>
		<IconInfo class="hidden h-5 w-5 shrink-0 text-(--insis-info) sm:block" aria-hidden="true" />
		<p class="min-w-0 flex-1 text-(--insis-text)">{{ t('components.timetable.PeriodNotice.text', { period: getPeriodLabel(otherPeriod) }) }}</p>
		<div class="flex shrink-0 flex-wrap gap-2">
			<button type="button" class="insis-btn insis-btn-primary" @click="startNew">
				{{ canKeep ? t('components.timetable.PeriodNotice.saveAndStart') : t('pages.courses.clearTimetable') }}
			</button>
			<button type="button" class="insis-btn insis-btn-secondary" @click="dismissedFor = key">{{ t('components.timetable.PeriodNotice.keep') }}</button>
		</div>
	</div>
</template>
