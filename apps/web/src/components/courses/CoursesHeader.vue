<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import AppMenu from '@web/components/common/AppMenu.vue'
import ConfirmDialog from '@web/components/common/ConfirmDialog.vue'
import { useCourseLabels, useTimetableUndo } from '@web/composables'
import { useFiltersStore, useScheduleSlotsStore, useTimetableStore, useWizardStore } from '@web/stores'
import IconSchool from '~icons/lucide/graduation-cap'
import IconTrash from '~icons/lucide/trash-2'

const { t } = useI18n()
const router = useRouter()
const filtersStore = useFiltersStore()
const timetableStore = useTimetableStore()
const wizardStore = useWizardStore()

const slotsStore = useScheduleSlotsStore()

const { getPeriodLabel } = useCourseLabels()
const { withUndo } = useTimetableUndo()

const studyPlanInfo = computed(() => ({
	titles: wizardStore.studyPlanTitles || [],
	idents: wizardStore.studyPlanIdents || []
}))

const periodLabel = computed(() => (filtersStore.period ? getPeriodLabel(filtersStore.period) : t('components.filters.FilterPanel.allSemesters')))

const selectedCoursesCount = computed(() => timetableStore.selectedCourseIds.length)

// Completed courses take a while to mark, so changing the plan asks even when the timetable is empty.
const confirmingPlanChange = ref(false)

function changePlan() {
	wizardStore.reset()
	// Let go of an open saved schedule first, or clearing would empty it.
	slotsStore.clearActiveSlot()
	timetableStore.clearAll()
	router.push('/')
}

function handleClearTimetable() {
	withUndo(t('pages.courses.timetableCleared'), () => timetableStore.clearAll())
}
</script>

<template>
	<header class="z-30 flex h-[52px] shrink-0 items-center gap-3 border-b border-(--insis-border) bg-(--insis-surface) px-4 shadow-(--insis-shadow-sm)">
		<!-- Left: logo + plan info -->
		<div class="flex min-w-0 items-center gap-3">
			<img src="/logo/kreditozrouti-transparent-cropped.png" alt="" class="h-8 w-8 shrink-0 object-contain" />
			<span class="hidden text-[15px] font-semibold text-(--insis-link) sm:block">{{ $t('pages.index.title') }}</span>

			<div class="hidden h-6 w-px shrink-0 bg-(--insis-border) sm:block" />

			<div class="flex min-w-0 flex-col">
				<div class="max-w-[400px] truncate text-[13px] font-medium text-(--insis-text)">
					{{ studyPlanInfo.titles.length > 0 ? studyPlanInfo.titles.join(' / ') : $t('pages.courses.studyPlanFallback') }}
				</div>
				<div class="truncate text-xs text-(--insis-text-2)">
					{{ periodLabel }}
				</div>
			</div>
		</div>

		<div class="flex-1" />

		<!-- On phones these two live in the menu. -->
		<div class="flex items-center gap-2">
			<button v-if="selectedCoursesCount > 0" type="button" class="insis-btn insis-btn-secondary h-8 max-sm:hidden" @click="handleClearTimetable">
				<IconTrash class="h-3.5 w-3.5" aria-hidden="true" />
				{{ $t('pages.courses.clearTimetable') }}
			</button>
			<button type="button" class="insis-btn insis-btn-secondary h-8 max-sm:hidden" @click="confirmingPlanChange = true">
				<IconSchool class="h-3.5 w-3.5" aria-hidden="true" />
				{{ $t('pages.courses.changePlan') }}
			</button>

			<AppMenu>
				<DropdownMenuItem class="insis-menu-item sm:hidden" @select="confirmingPlanChange = true">
					<IconSchool class="h-4 w-4 shrink-0" aria-hidden="true" />
					{{ $t('pages.courses.changePlan') }}
				</DropdownMenuItem>
				<DropdownMenuItem v-if="selectedCoursesCount > 0" class="insis-menu-item sm:hidden" @select="handleClearTimetable">
					<IconTrash class="h-4 w-4 shrink-0" aria-hidden="true" />
					{{ $t('pages.courses.clearTimetable') }}
				</DropdownMenuItem>
			</AppMenu>
		</div>

		<ConfirmDialog
			v-model:open="confirmingPlanChange"
			:title="$t('pages.courses.changePlanTitle')"
			:description="$t('pages.courses.changePlanConfirm')"
			:confirm-label="$t('pages.courses.changePlan')"
			@confirm="changePlan"
		/>
	</header>
</template>
