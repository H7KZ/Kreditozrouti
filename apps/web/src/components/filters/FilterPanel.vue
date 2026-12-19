<script setup lang="ts">
import type { FilterFacet } from '@web/composables'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import CollapsibleSection from '@web/components/common/CollapsibleSection.vue'
import CourseStatusFilter from '@web/components/filters/CourseStatusFilter.vue'
import FilterCheckboxGroup from '@web/components/filters/FilterCheckboxGroup.vue'
import FilterMinRating from '@web/components/filters/FilterMinRating.vue'
import FilterTimeRange from '@web/components/filters/FilterTimeRange.vue'
import { useCourseLabels, useDebouncedFn, useFilterFacets } from '@web/composables'
import { useCompletedCoursesStore, useCoursesStore, useFiltersStore, useTimetableStore, useWizardStore } from '@web/stores'
import IconCalendarCheck from '~icons/lucide/calendar-check'
import IconCircleCheck from '~icons/lucide/circle-check'
import IconFilter from '~icons/lucide/filter'
import IconRotateCcw from '~icons/lucide/rotate-ccw'
import Search from '~icons/lucide/search'
import IconSparkles from '~icons/lucide/sparkles'

/** The phone sheet has a heading of its own. */
defineProps<{ hideTitle?: boolean }>()

const { t } = useI18n({ useScope: 'global' })
const coursesStore = useCoursesStore()
const filtersStore = useFiltersStore()
const timetableStore = useTimetableStore()
const completedCoursesStore = useCompletedCoursesStore()
const wizardStore = useWizardStore()

const { getPeriodLabel } = useCourseLabels()

const localTitleSearch = ref(filtersStore.filters.title ?? '')
const syllabusSearchValue = ref(filtersStore.filters.search ?? '')

// The filters can also be cleared from outside this panel.
watch(
	() => filtersStore.filters.title,
	title => (localTitleSearch.value = title ?? '')
)
watch(
	() => filtersStore.filters.search,
	search => (syllabusSearchValue.value = search ?? '')
)

const ALL_SEMESTERS = 'all'

const periodChoices = computed(() => [
	...filtersStore.periodOptions.map(period => ({ value: `${period.semester}-${period.year}`, label: getPeriodLabel(period), period })),
	// Without a plan this would list the same course once per year.
	...(wizardStore.studyPlanId ? [{ value: ALL_SEMESTERS, label: t('components.filters.FilterPanel.allSemesters'), period: null }] : [])
])

const selectedPeriod = computed({
	get: () => (filtersStore.period ? `${filtersStore.period.semester}-${filtersStore.period.year}` : ALL_SEMESTERS),
	set: value => {
		filtersStore.setPeriod(periodChoices.value.find(choice => choice.value === value)?.period ?? null)
		coursesStore.fetchCourses()
	}
})

// Debounced search using composable
const debouncedFetchCourses = useDebouncedFn(() => {
	filtersStore.setFilter('title', localTitleSearch.value)
	if (localTitleSearch.value) {
		syllabusSearchValue.value = ''
		filtersStore.setFilter('search', '')
	}
	coursesStore.fetchCourses()
}, 750)

const debouncedFetchSyllabusSearch = useDebouncedFn(() => {
	filtersStore.setFilter('search', syllabusSearchValue.value)
	if (syllabusSearchValue.value) {
		localTitleSearch.value = ''
		filtersStore.setFilter('title', '')
	}
	coursesStore.fetchCourses()
}, 800)

const facets = useFilterFacets()
const visibleFacets = computed(() => facets.value.filter(facet => facet.facets?.length > 0))

// Count active time filters
const activeTimeFilterCount = computed(() => (filtersStore.filters.include_times?.length || 0) + (filtersStore.filters.exclude_times?.length || 0))

// Check if there are any selected courses to show the status filter
const hasSelectedCourses = computed(() => timetableStore.selectedCourseIds.length > 0)

// Completed courses info
const completedCourseCount = computed(() => completedCoursesStore.completedCourseIdents.length)
const hasCompletedCourses = computed(() => completedCourseCount.value > 0)

/**
 * Whether completed courses are currently being filtered out.
 * True when completed_course_idents filter is active (courses are hidden).
 */
const isHidingCompletedCourses = computed(() => (filtersStore.filters.completed_course_idents?.length ?? 0) > 0)

/**
 * Toggle showing/hiding completed courses.
 * When toggled on: sets completed_course_idents from wizard.
 * When toggled off: clears the filter to show all courses.
 */
function toggleShowCompletedCourses() {
	if (isHidingCompletedCourses.value) {
		// Show completed courses (clear filter)
		filtersStore.filters.completed_course_idents = []
	} else {
		// Hide completed courses (apply filter)
		filtersStore.filters.completed_course_idents = [...completedCoursesStore.completedCourseIdents]
	}
	coursesStore.fetchCourses()
}

function handleFacetChange(facet: FilterFacet, values: string[]) {
	facet.set(values)
	coursesStore.fetchCourses()
}

function handleTitleSearchInput(event: Event) {
	const target = event.target as HTMLInputElement
	localTitleSearch.value = target.value
	debouncedFetchCourses()
}

function handleSyllabusSearchInput(event: Event) {
	const target = event.target as HTMLInputElement
	syllabusSearchValue.value = target.value
	debouncedFetchSyllabusSearch()
}

function handleResetFilters() {
	coursesStore.resetFilters()
}
</script>

<template>
	<div class="insis-search-panel">
		<div class="mb-4 flex min-h-6 items-center justify-between">
			<div v-if="!hideTitle" class="flex items-center gap-2 text-sm font-medium text-(--insis-text)">
				<IconFilter class="h-4 w-4" aria-hidden="true" />
				{{ $t('common.filters') }}
				<span
					v-if="filtersStore.activeFilterCount > 0"
					class="rounded-full bg-(--insis-blue) px-1.5 py-0.5 text-xs text-white"
					:aria-label="$t('components.filters.FilterPanel.activeFilterCount', { count: filtersStore.activeFilterCount })"
				>
					{{ filtersStore.activeFilterCount }}
				</span>
			</div>
			<button
				v-if="filtersStore.hasActiveFilters"
				type="button"
				class="insis-btn-text flex items-center gap-1 text-xs"
				:aria-label="$t('common.reset')"
				@click="handleResetFilters"
			>
				<IconRotateCcw class="h-3 w-3" aria-hidden="true" />
				{{ $t('common.reset') }}
			</button>
		</div>

		<div class="mb-3">
			<label class="insis-label" for="period-select">{{ $t('components.filters.FilterPanel.semester') }}</label>
			<select id="period-select" v-model="selectedPeriod" class="insis-select">
				<option v-for="choice in periodChoices" :key="choice.value" :value="choice.value">{{ choice.label }}</option>
			</select>
		</div>

		<div v-if="hasSelectedCourses || hasCompletedCourses" class="mb-3 flex flex-wrap gap-1.5">
			<button
				v-if="hasSelectedCourses"
				type="button"
				:aria-pressed="filtersStore.fitScoreActive"
				:title="$t('components.filters.FilterPanel.fitsTimetableHint')"
				:class="['insis-chip h-7', filtersStore.fitScoreActive && 'insis-chip-active']"
				@click="filtersStore.fitScoreActive = !filtersStore.fitScoreActive"
			>
				<IconSparkles class="h-3 w-3 shrink-0" aria-hidden="true" />
				{{ $t('components.filters.FilterPanel.fitsTimetable') }}
			</button>

			<button
				v-if="hasSelectedCourses"
				type="button"
				:aria-pressed="filtersStore.hideConflictingCourses"
				:title="$t('components.filters.FilterPanel.hideConflictingCoursesHelp')"
				:class="['insis-chip h-7', filtersStore.hideConflictingCourses && 'insis-chip-active']"
				@click="coursesStore.toggleHideConflictingCourses"
			>
				<IconCalendarCheck class="h-3 w-3 shrink-0" aria-hidden="true" />
				{{ $t('components.filters.FilterPanel.hideConflictingCourses') }}
			</button>

			<button
				v-if="hasCompletedCourses"
				type="button"
				:aria-pressed="!isHidingCompletedCourses"
				:title="$t('components.filters.FilterPanel.completedCoursesCount', { count: completedCourseCount })"
				:class="['insis-chip h-7', !isHidingCompletedCourses && 'insis-chip-active']"
				@click="toggleShowCompletedCourses"
			>
				<IconCircleCheck class="h-3 w-3 shrink-0" aria-hidden="true" />
				{{ $t('components.filters.FilterPanel.showCompletedCourses', { count: completedCourseCount }) }}
			</button>
		</div>

		<CourseStatusFilter />

		<div class="mb-3 border-b border-(--insis-border-light) pb-3 last:mb-0 last:border-b-0">
			<!-- Title Search -->
			<div class="w-full flex-1 py-1">
				<label class="insis-label" for="title-search">
					{{ $t('components.filters.FilterPanel.searchLabel') }}
				</label>
				<div class="relative">
					<Search class="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-(--insis-text-3)" aria-hidden="true" />
					<input
						id="title-search"
						type="text"
						class="insis-input pl-9"
						:placeholder="$t('components.filters.FilterPanel.searchPlaceholder')"
						:value="localTitleSearch"
						:aria-label="$t('components.filters.FilterPanel.searchLabel')"
						@input="handleTitleSearchInput"
					/>
				</div>
			</div>

			<!-- Full-Text Search -->
			<div class="mt-2 w-full flex-1 space-y-1 py-1">
				<label class="text-xs font-medium text-(--insis-text-2)" for="syllabus-search">
					{{ $t('filters.syllabusSearch') }}
				</label>
				<div class="relative">
					<input
						id="syllabus-search"
						v-model="syllabusSearchValue"
						type="text"
						:placeholder="$t('filters.syllabusSearchPlaceholder')"
						class="insis-input w-full pl-8 text-sm"
						@input="handleSyllabusSearchInput"
					/>
					<Search class="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-(--insis-text-3)" />
				</div>
				<p class="text-[11px] text-(--insis-text-3)">
					{{ $t('filters.syllabusSearchHint') }}
				</p>
			</div>
		</div>

		<!-- Time Range Filter (collapsible) -->
		<div class="mb-3 border-b border-(--insis-border-light) pb-3 last:mb-0 last:border-b-0">
			<CollapsibleSection
				:title="$t('components.filters.FilterPanel.timeRestriction')"
				:badge="activeTimeFilterCount > 0 ? activeTimeFilterCount : undefined"
				:default-open="true"
			>
				<FilterTimeRange />
			</CollapsibleSection>
		</div>

		<FilterMinRating />

		<div v-for="facet in visibleFacets" :key="facet.key" class="mb-3 border-b border-(--insis-border-light) pb-3 last:mb-0 last:border-b-0">
			<FilterCheckboxGroup
				:label="facet.label"
				:hint="facet.hint"
				:facets="facet.facets"
				:translations="facet.translations"
				:selected="facet.selected?.map(String) ?? []"
				:searchable="facet.searchable"
				:ordered="facet.ordered"
				:default-collapsed="facet.defaultCollapsed"
				@update:selected="values => handleFacetChange(facet, values)"
			/>
		</div>
	</div>
</template>
