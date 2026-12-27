<script setup lang="ts">
import type { CoursesFilter } from '@kreditozrouti/types'
import { computed, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useSeoMeta } from '@unhead/vue'
import { getUpcomingPeriod } from '@kreditozrouti/core/domain/period'
import analytics from '@web/analytics'
import CoursesHeader from '@web/components/courses/CoursesHeader.vue'
import CourseStatusSummary from '@web/components/courses/CourseStatusSummary.vue'
import CourseTable from '@web/components/courses/CourseTable.vue'
import MobileBottomNav from '@web/components/common/MobileBottomNav.vue'
import ActiveFilterChips from '@web/components/filters/ActiveFilterChips.vue'
import FilterFullScreen from '@web/components/filters/FilterFullScreen.vue'
import FilterPanel from '@web/components/filters/FilterPanel.vue'
import OptimizerTab from '@web/components/optimizer/OptimizerTab.vue'
import ScheduleSlotsPanel from '@web/components/timetable/ScheduleSlotsPanel.vue'
import TimetablePeriodNotice from '@web/components/timetable/TimetablePeriodNotice.vue'
import TimetableGrid from '@web/components/timetable/TimetableGrid.vue'
import { resetCourseStatusFilter } from '@web/composables/useCourseStatusFilter'
import { computeFitScores, useCourseLabels } from '@web/composables'
import { useCoursesStore, useFiltersStore, useTimetableStore, useUIStore, useWizardStore } from '@web/stores'
import IconCalendar from '~icons/lucide/calendar'
import IconCalendarMinus2 from '~icons/lucide/calendar-minus-2'
import IconTable from '~icons/lucide/table'
import IconSparkles from '~icons/lucide/sparkles'

const { t } = useI18n()
const router = useRouter()
const coursesStore = useCoursesStore()
const filtersStore = useFiltersStore()
const timetableStore = useTimetableStore()
const uiStore = useUIStore()
const wizardStore = useWizardStore()

const { getPeriodLabel } = useCourseLabels()
const pageTitle = () => `${t('pages.courses.myTimetable')} | ${getPeriodLabel(filtersStore.period ?? getUpcomingPeriod())} – Kreditožrouti`

useSeoMeta({
	title: pageTitle,
	ogTitle: pageTitle,
	description: () => t('pages.courses.metaDescription'),
	ogDescription: () => t('pages.courses.metaDescription')
})

watch(
	() => wizardStore.completed,
	completed => {
		if (!completed) {
			router.push('/')
		}
	},
	{ immediate: true }
)

/** Filters counted in the usage statistics, with the names the statistics use. Only the name is sent, never the value. */
const TRACKED_FILTERS = {
	title: 'search',
	search: 'syllabus',
	faculty_ids: 'faculty',
	levels: 'study_level',
	campuses: 'campus',
	languages: 'language',
	groups: 'course_group',
	categories: 'category',
	ects: 'ects',
	mode_of_completions: 'completion',
	lecturers: 'lecturer',
	studolog_min_score: 'rating',
	studolog_difficulties: 'difficulty',
	include_times: 'time'
} as const satisfies Partial<Record<keyof CoursesFilter, string>>

for (const key of Object.keys(TRACKED_FILTERS) as (keyof typeof TRACKED_FILTERS)[]) {
	watch(
		() => JSON.stringify(filtersStore.filters[key] ?? ''),
		() => {
			if (filtersStore.filters[key] && JSON.stringify(filtersStore.filters[key]) !== '[]')
				analytics.track('filter_used', { filter_type: TRACKED_FILTERS[key] })
		}
	)
}
watch(
	() => filtersStore.hideConflictingCourses,
	isHiding => {
		if (isHiding) analytics.track('filter_used', { filter_type: 'hide_conflicts' })
	}
)

onMounted(async () => {
	if (wizardStore.completed && wizardStore.studyPlanId) {
		coursesStore.initializeFromWizard()
		await coursesStore.fetchCourses()
	}
})

onUnmounted(() => {
	coursesStore.closeList()
	resetCourseStatusFilter()
})

const LEGEND = [
	{ label: 'unitTypes.lecture', class: 'bg-(--insis-block-lecture)' },
	{ label: 'unitTypes.exercise', class: 'bg-(--insis-block-exercise)' },
	{ label: 'unitTypes.seminar', class: 'bg-(--insis-block-seminar)' },
	{ label: 'unitTypes.dateOnly', class: 'bg-(--insis-block-date-only)' },
	{ label: 'pages.courses.conflict', class: 'ring-2 ring-(--insis-danger)' }
]

const disableEmptyTimetable = ref(false)
const showEmptyTimetable = computed(() => uiStore.viewMode === 'timetable' && timetableStore.selectedCourseIds.length === 0 && !disableEmptyTimetable.value)

const selectedCoursesCount = computed(() => timetableStore.selectedCourseIds.length)

const fitScores = computed(() => {
	if (!filtersStore.fitScoreActive) return
	if (timetableStore.selectedUnits.length === 0) return
	return computeFitScores(coursesStore.courses, timetableStore.selectedUnits)
})

function showAllSemesters() {
	filtersStore.setPeriod(null)
	coursesStore.fetchCourses()
}

const content = useTemplateRef<HTMLElement>('content')

async function turnPage(turn: () => void) {
	turn()
	await coursesStore.fetchCourses()
	content.value?.scrollTo({ top: 0 })
}
</script>

<template>
	<div v-if="wizardStore.completed" class="flex h-dvh flex-col overflow-hidden">
		<!-- Header -->
		<CoursesHeader />

		<!-- Body -->
		<div class="flex flex-1 overflow-hidden">
			<!-- Sidebar / Filter Panel -->
			<aside
				class="hidden shrink-0 flex-col overflow-hidden border-r border-(--insis-border) bg-(--insis-surface) lg:flex lg:w-[280px] lg:min-w-[290px] xl:w-[300px] xl:min-w-[300px]"
			>
				<FilterPanel />
			</aside>

			<!-- Main Content -->
			<main class="flex flex-1 flex-col overflow-hidden">
				<h1 class="sr-only">{{ $t('pages.courses.heading') }}</h1>
				<!-- Status bar (only when courses selected) -->
				<div v-if="selectedCoursesCount > 0" class="shrink-0 border-b border-(--insis-border) bg-(--insis-surface) px-4 lg:border-b-0">
					<CourseStatusSummary />
				</div>

				<!-- Tab bar -->
				<div class="hidden shrink-0 items-end gap-2 border-b border-(--insis-border) bg-(--insis-surface) px-4 lg:flex">
					<nav class="insis-tabs w-full pt-1" :aria-label="$t('common.mainNavigation')">
						<button
							type="button"
							class="insis-tab"
							:class="{ 'insis-tab-active': uiStore.viewMode === 'list' }"
							:aria-current="uiStore.viewMode === 'list' ? 'page' : undefined"
							@click="uiStore.switchToListView"
						>
							<IconTable class="h-3.5 w-3.5" aria-hidden="true" />
							{{ $t('pages.courses.courseList') }}
							<span v-if="coursesStore.pagination.total" class="ml-0.5 text-[11px] text-(--insis-text-3)">
								({{ coursesStore.pagination.total }})
							</span>
						</button>
						<button
							type="button"
							class="insis-tab"
							:class="{ 'insis-tab-active': uiStore.viewMode === 'timetable' }"
							:aria-current="uiStore.viewMode === 'timetable' ? 'page' : undefined"
							@click="uiStore.switchToTimetableView"
						>
							<IconCalendar class="h-3.5 w-3.5" aria-hidden="true" />
							{{ $t('pages.courses.myTimetable') }}
							<span v-if="selectedCoursesCount > 0" class="ml-0.5 text-[11px] text-(--insis-text-3)">({{ selectedCoursesCount }})</span>
						</button>
						<button
							type="button"
							class="insis-tab"
							:class="{ 'insis-tab-active': uiStore.viewMode === 'optimizer' }"
							:aria-current="uiStore.viewMode === 'optimizer' ? 'page' : undefined"
							@click="uiStore.switchToOptimizerView"
						>
							<IconSparkles class="h-3.5 w-3.5" aria-hidden="true" />
							{{ $t('pages.courses.optimizer') }}
						</button>
					</nav>
				</div>

				<!-- Optimizer tab fills full height with its own internal scroll -->
				<OptimizerTab
					v-if="uiStore.viewMode === 'optimizer'"
					id="main-content"
					class="flex-1 overflow-hidden pb-[calc(3.5rem+max(0.5rem,env(safe-area-inset-bottom)))] lg:pb-0"
				/>

				<!-- Positioned, or the hidden labels inside it escape its scrolling and stretch the whole page. -->
				<div
					v-else
					id="main-content"
					ref="content"
					class="relative flex-1 overflow-y-auto p-4 pb-[calc(3.5rem+max(0.5rem,env(safe-area-inset-bottom)))] lg:pb-[max(1rem,env(safe-area-inset-bottom))]"
					:aria-busy="coursesStore.loading"
				>
					<TimetablePeriodNotice />
					<ActiveFilterChips v-if="uiStore.viewMode === 'list'" />

					<!-- First load. Later ones keep the list in place and dim it. -->
					<div
						v-if="coursesStore.loading && coursesStore.courses.length === 0 && uiStore.viewMode === 'list'"
						class="flex items-center justify-center py-12"
					>
						<div class="text-center" role="status" :aria-label="$t('common.loadingCourses')">
							<div class="insis-spinner mx-auto mb-3" aria-hidden="true" />
							<p class="text-[12px] text-(--insis-text-3)">{{ $t('pages.courses.loadingCourses') }}</p>
						</div>
					</div>

					<!-- Error -->
					<div
						v-else-if="coursesStore.error && uiStore.viewMode === 'list'"
						class="rounded border border-(--insis-danger-border) bg-(--insis-danger-light) p-4 text-sm text-(--insis-danger)"
					>
						<p class="font-medium">{{ $t('pages.courses.loadingError') }}</p>
						<button type="button" class="insis-btn-text mt-2" @click="() => coursesStore.fetchCourses()">
							{{ $t('common.tryAgain') }}
						</button>
					</div>

					<!-- List View -->
					<template v-else-if="uiStore.viewMode === 'list'">
						<!-- Empty state -->
						<div v-if="coursesStore.courses.length === 0" class="py-12 text-center">
							<p class="text-(--insis-text-3)">{{ $t('pages.courses.noCoursesFound') }}</p>
							<button v-if="filtersStore.hasActiveFilters" type="button" class="insis-btn-text mt-2 text-sm" @click="coursesStore.resetFilters">
								{{ $t('pages.courses.clearFilters') }}
							</button>
							<button
								v-else-if="filtersStore.period && wizardStore.studyPlanId"
								type="button"
								class="insis-btn-text mt-2 text-sm"
								@click="showAllSemesters"
							>
								{{ $t('pages.courses.showAllSemesters') }}
							</button>
						</div>

						<CourseTable v-else :fit-scores="fitScores" :class="coursesStore.loading && 'opacity-50 transition-opacity delay-150'" />

						<!-- Pagination -->
						<div
							v-if="coursesStore.pagination.total > coursesStore.pagination.limit"
							class="mt-4 flex flex-col items-center gap-3 border-t border-(--insis-border) pt-4 sm:flex-row sm:justify-between"
						>
							<p class="text-center text-[12px] text-(--insis-text-3) sm:text-left">
								{{
									$t('pages.courses.showingResults', {
										from: coursesStore.pagination.offset + 1,
										to: Math.min(coursesStore.pagination.offset + coursesStore.pagination.count, coursesStore.pagination.total),
										total: coursesStore.pagination.total
									})
								}}
							</p>
							<div class="flex w-full items-center gap-2 sm:w-auto">
								<button
									type="button"
									class="insis-btn insis-btn-secondary flex-1 justify-center sm:flex-none"
									:disabled="!coursesStore.hasPrevPage"
									:aria-label="$t('common.previousPage')"
									@click="turnPage(coursesStore.prevPage)"
								>
									← {{ $t('common.previous') }}
								</button>
								<span class="text-[12px] text-(--insis-text-2)" aria-live="polite">
									{{ $t('pages.courses.pageInfo', { current: coursesStore.currentPage, total: coursesStore.totalPages }) }}
								</span>
								<button
									type="button"
									class="insis-btn insis-btn-secondary flex-1 justify-center sm:flex-none"
									:disabled="!coursesStore.hasNextPage"
									:aria-label="$t('common.nextPage')"
									@click="turnPage(coursesStore.nextPage)"
								>
									{{ $t('common.next') }} →
								</button>
							</div>
						</div>
					</template>

					<!-- Timetable View -->
					<template v-else-if="uiStore.viewMode === 'timetable'">
						<ScheduleSlotsPanel />

						<TimetableGrid>
							<!-- Empty timetable -->
							<div
								v-if="showEmptyTimetable"
								class="absolute inset-0 flex flex-col items-center justify-center bg-(--insis-surface)/80 py-12 text-center"
							>
								<div class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-(--insis-bg)">
									<IconCalendarMinus2 class="h-7 w-7 text-(--insis-text-3)" />
								</div>
								<p class="mb-1 text-[15px] font-medium text-(--insis-text)">
									{{ $t('pages.courses.emptyTimetable.title') }}
								</p>
								<p class="mb-5 text-sm text-(--insis-text-3)">
									{{ $t('pages.courses.emptyTimetable.description') }}
								</p>
								<div class="flex flex-col items-center gap-3">
									<button type="button" class="insis-btn insis-btn-primary" @click="uiStore.switchToListView">
										{{ $t('pages.courses.emptyTimetable.browseCourses') }}
									</button>
									<button type="button" class="insis-btn insis-btn-secondary" @click="() => (disableEmptyTimetable = true)">
										{{ $t('pages.courses.emptyTimetable.orDragTimetable') }}
									</button>
								</div>
							</div>
						</TimetableGrid>

						<ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-(--insis-text-2)" :aria-label="$t('common.legend')">
							<li v-for="item in LEGEND" :key="item.label" class="flex items-center gap-1.5">
								<span :class="['h-2.5 w-2.5 rounded-sm', item.class]" aria-hidden="true" />
								{{ $t(item.label) }}
							</li>
						</ul>
					</template>
				</div>
			</main>
		</div>

		<FilterFullScreen />
		<MobileBottomNav class="lg:hidden" />
	</div>
</template>
