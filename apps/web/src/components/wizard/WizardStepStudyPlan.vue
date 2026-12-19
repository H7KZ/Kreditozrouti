<script setup lang="ts">
import type { FacetItem, StudyPlanWithRelationsDTO } from '@kreditozrouti/types'
import { computed, ref } from 'vue'
import { useCourseLabels, useDebouncedFn } from '@web/composables'
import IconCheck from '~icons/lucide/check'
import IconChevronLeft from '~icons/lucide/chevron-left'
import IconInfo from '~icons/lucide/info'
import Search from '~icons/lucide/search'
import IconX from '~icons/lucide/x'

/*
 * WizardStepStudyPlan
 * Step 3: Study plan selection - supports multi-select for base plan + specializations
 * Refactored to use composables for labels and debounced search.
 */

// Composables
const { getLevelLabel } = useCourseLabels()

/** Represents a selected study plan */
interface SelectedStudyPlan {
	id: number
	ident: string | null
	title: string | null
}

interface Props {
	studyPlans: StudyPlanWithRelationsDTO[]
	levelFacets: FacetItem[]
	levelFilter: string[]
	titleSearch: string
	/** Array of selected study plans */
	selectedPlans?: SelectedStudyPlan[]
}

interface Emits {
	/** Toggle selection of a study plan */
	(e: 'toggle', id: number, ident: string, title: string, year: number | null, semester: string | null): void

	(e: 'setLevelFilter', levels: string[]): void

	(e: 'setTitleSearch', search: string): void

	(e: 'back'): void

	(e: 'complete'): void
}

const props = withDefaults(defineProps<Props>(), {
	selectedPlans: () => []
})
const emit = defineEmits<Emits>()

const localTitleSearch = ref(props.titleSearch)

// Debounced search using composable
const debouncedSetTitleSearch = useDebouncedFn((value: string) => {
	emit('setTitleSearch', value)
}, 250)

/** Whether to show the specialization info banner */
const showSpecializationInfo = ref(true)

/** Check if a study plan is selected */
function isSelected(planId: number): boolean {
	return props.selectedPlans.some(p => p.id === planId)
}

/** Number of selected plans */
const selectedCount = computed(() => props.selectedPlans.length)

/** Whether user can proceed (at least one plan selected) */
const canProceed = computed(() => selectedCount.value > 0)

function handleTitleSearchInput(event: Event) {
	const value = (event.target as HTMLInputElement).value
	localTitleSearch.value = value
	debouncedSetTitleSearch(value)
}

function toggleLevelFilter(level: string) {
	const newLevels = props.levelFilter.includes(level) ? props.levelFilter.filter(l => l !== level) : [...props.levelFilter, level]
	emit('setLevelFilter', newLevels)
}

/** Toggle selection of a study plan */
function handleTogglePlan(plan: StudyPlanWithRelationsDTO) {
	emit('toggle', plan.id, plan.ident || '', plan.title || '', plan.year ?? null, plan.semester ?? null)
}

/** Proceed with current selection */
function handleProceed() {
	if (canProceed.value) {
		emit('complete')
	}
}

function handleBack() {
	emit('back')
}

function dismissSpecializationInfo() {
	showSpecializationInfo.value = false
}
</script>

<template>
	<div>
		<div class="mb-4 flex items-center gap-4">
			<button type="button" class="insis-btn-text flex items-center gap-1" @click="handleBack">
				<IconChevronLeft class="h-4 w-4" />
				{{ $t('common.back') }}
			</button>
			<h2 class="text-lg font-medium text-(--insis-text)">{{ $t('components.wizard.WizardStepStudyPlan.title') }}</h2>
		</div>

		<p class="mb-4 text-sm text-(--insis-text-2)">{{ $t('components.wizard.WizardStepStudyPlan.description') }}</p>

		<!-- Specialization Info Banner -->
		<div v-if="showSpecializationInfo" class="mb-4 flex items-start gap-3 rounded border border-(--insis-blue) bg-(--insis-blue-light) p-3">
			<IconInfo class="mt-0.5 h-5 w-5 shrink-0 text-(--insis-link)" />
			<div class="flex-1">
				<p class="text-sm font-medium text-(--insis-link-hover)">
					{{ $t('components.wizard.WizardStepStudyPlan.specializationInfoTitle') }}
				</p>
				<p class="text-sm text-(--insis-text-2)">
					{{ $t('components.wizard.WizardStepStudyPlan.specializationInfoDescription') }}
				</p>
			</div>
			<button type="button" class="insis-icon-btn -mt-1 shrink-0" :aria-label="$t('common.close')" @click="dismissSpecializationInfo">
				<IconX class="h-4 w-4" />
			</button>
		</div>

		<!-- Filters -->
		<div class="mb-6 flex flex-wrap gap-4">
			<!-- Title Search -->
			<div class="min-w-[200px] flex-1">
				<label class="insis-label" for="title-search">{{ $t('components.wizard.WizardStepStudyPlan.searchLabel') }}</label>
				<div class="relative">
					<Search class="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-(--insis-text-3)" />
					<input
						id="title-search"
						type="text"
						class="insis-input pl-9"
						:placeholder="$t('components.wizard.WizardStepStudyPlan.searchPlaceholder')"
						:value="localTitleSearch"
						@input="handleTitleSearchInput"
					/>
				</div>
			</div>

			<!-- Level Filter -->
			<div v-if="levelFacets.length > 0">
				<span class="insis-label">{{ $t('components.wizard.WizardStepStudyPlan.levelLabel') }}</span>
				<div class="flex flex-wrap gap-2">
					<button
						v-for="level in levelFacets"
						:key="`level-${level.value}`"
						type="button"
						:class="['insis-chip', levelFilter.includes(level.value as string) && 'insis-chip-active']"
						:aria-pressed="levelFilter.includes(level.value as string)"
						@click="toggleLevelFilter(level.value as string)"
					>
						{{ getLevelLabel(level.value as string) }}
						<span class="ml-1 opacity-75">({{ level.count }})</span>
					</button>
				</div>
			</div>
		</div>

		<!-- Results count and selection info -->
		<div class="mb-4 flex flex-wrap items-center justify-between gap-y-2">
			<p class="text-sm text-(--insis-text-2)">
				{{ $t('components.wizard.WizardStepStudyPlan.resultsCount', { count: studyPlans.length }) }}
			</p>
		</div>

		<!-- Study Plans Grid -->
		<div v-if="studyPlans.length === 0" class="insis-panel insis-panel-info">
			<p>{{ $t('components.wizard.WizardStepStudyPlan.noResults') }}</p>
		</div>

		<div v-else class="grid gap-3 sm:grid-cols-2">
			<button
				v-for="plan in studyPlans"
				:key="plan.id"
				type="button"
				:aria-pressed="isSelected(plan.id)"
				:class="[
					'flex cursor-pointer items-start justify-between gap-3 rounded border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--insis-blue)',
					isSelected(plan.id)
						? 'border-(--insis-blue) bg-(--insis-blue-light) ring-1 ring-(--insis-blue)'
						: 'border-(--insis-border) bg-(--insis-surface) hover:border-(--insis-blue) hover:bg-(--insis-surface-2)'
				]"
				@click="handleTogglePlan(plan)"
			>
				<span class="min-w-0 flex-1">
					<span class="flex flex-wrap items-center gap-2">
						<span class="insis-course-code text-sm">{{ plan.ident }}</span>
						<span
							v-if="plan.level"
							:class="['insis-badge text-xs', plan.level.toLowerCase().includes('bakalář') ? 'insis-badge-info' : 'insis-badge-success']"
						>
							{{ getLevelLabel(plan.level) }}
						</span>
					</span>
					<span class="mt-1 block font-medium wrap-break-word text-(--insis-text)">{{ plan.title }}</span>
					<span v-if="plan.mode_of_study" class="mt-0.5 block text-xs text-(--insis-text-2)">{{ plan.mode_of_study }}</span>
				</span>
				<span
					:class="[
						'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border-2',
						isSelected(plan.id) ? 'border-(--insis-blue) bg-(--insis-blue) text-white' : 'border-(--insis-border-mid)'
					]"
					aria-hidden="true"
				>
					<IconCheck v-if="isSelected(plan.id)" class="h-3 w-3" />
				</span>
			</button>
		</div>

		<!-- Stays in view, because a faculty can have a hundred plans. -->
		<div
			class="sticky bottom-0 z-10 -mx-4 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-(--insis-border) bg-(--insis-surface) px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-8 sm:px-8"
		>
			<span class="text-sm" :class="selectedCount > 0 ? 'font-medium text-(--insis-link)' : 'text-(--insis-text-2)'" aria-live="polite">
				{{ $t('components.wizard.WizardStepStudyPlan.selectedCount', { count: selectedCount }) }}
			</span>
			<button type="button" class="insis-btn insis-btn-primary h-10 px-6" :disabled="!canProceed" @click="handleProceed">
				{{ $t('components.wizard.WizardStepStudyPlan.proceed') }}
			</button>
		</div>
	</div>
</template>
