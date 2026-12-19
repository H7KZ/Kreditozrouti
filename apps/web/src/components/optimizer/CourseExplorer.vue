<script setup lang="ts">
import type {
	CoursesFilter,
	ExploreResultDTO,
	FacetItem,
	InSISStudyPlanCourseCategory,
	InSISStudyPlanCourseGroup,
	SolverConstraints
} from '@kreditozrouti/types'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { MAX_EXPLORE_POOL_SIZE } from '@kreditozrouti/core/domain/optimizer'
import { fetchCourses, postOptimize } from '@web/services'
import { useCompletedCoursesStore, useFiltersStore, useWizardStore } from '@web/stores'
import CandidateFit from './CandidateFit.vue'
import MiniTimetable from './MiniTimetable.vue'
import IconSparkles from '~icons/lucide/sparkles'
import IconLoaderCircle from '~icons/lucide/loader-circle'
import IconChevronDown from '~icons/lucide/chevron-down'

// Categories worth exploring (skip prohibited/beyond_scope/exchange_program).
const EXPLORABLE: InSISStudyPlanCourseCategory[] = ['compulsory', 'elective', 'language', 'state_exam', 'physical_education']

const props = defineProps<{
	basketIds: number[]
	constraints: SolverConstraints
}>()

const emit = defineEmits<{
	(e: 'apply', result: ExploreResultDTO): void
}>()

const { t } = useI18n()
const wizardStore = useWizardStore()
const filtersStore = useFiltersStore()
const completedCoursesStore = useCompletedCoursesStore()

const expanded = ref(false)
const groupFacets = ref<FacetItem[]>([])
const categoryFacets = ref<FacetItem[]>([])
const selectedGroup = ref<InSISStudyPlanCourseGroup | null>(null)
const selectedCategory = ref<InSISStudyPlanCourseCategory | null>(null)
const results = ref<ExploreResultDTO[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
const hasRun = ref(false)
const fits = computed(() => results.value.filter(result => result.best_candidate))

const hasStudyPlan = computed(() => wizardStore.studyPlanIds.length > 0)
const categories = computed(() => EXPLORABLE.flatMap(value => categoryFacets.value.filter(facet => facet.value === value && facet.count > 0)))

/** The plan's courses in the planned semester that are still to be completed. */
const pool = computed<Partial<CoursesFilter>>(() => ({
	study_plan_ids: wizardStore.studyPlanIds,
	semesters: filtersStore.filters.semesters?.length ? filtersStore.filters.semesters : undefined,
	years: filtersStore.filters.years?.length ? filtersStore.filters.years : undefined,
	completed_course_idents: completedCoursesStore.completedCourseIdents.length ? completedCoursesStore.completedCourseIdents : undefined,
	groups: selectedGroup.value ? [selectedGroup.value] : undefined
}))

watch(
	[expanded, pool],
	async () => {
		if (!expanded.value || !hasStudyPlan.value) return
		try {
			const { facets } = await fetchCourses({ ...pool.value, limit: 0 })
			groupFacets.value = facets.groups.filter(facet => facet.count > 0)
			categoryFacets.value = facets.categories
			if (selectedCategory.value && !categories.value.some(facet => facet.value === selectedCategory.value)) selectedCategory.value = null
		} catch {
			error.value = t('components.optimizer.CourseExplorer.error')
		}
	},
	{ deep: true }
)

function clearResults() {
	results.value = []
	hasRun.value = false
	error.value = null
}

function selectGroup(group: InSISStudyPlanCourseGroup) {
	selectedGroup.value = selectedGroup.value === group ? null : group
	clearResults()
}

function selectCategory(category: InSISStudyPlanCourseCategory) {
	selectedCategory.value = selectedCategory.value === category ? null : category
	clearResults()
}

async function findFits() {
	if (!selectedCategory.value) return
	clearResults()
	loading.value = true

	try {
		const { data } = await fetchCourses({ ...pool.value, categories: [selectedCategory.value], limit: MAX_EXPLORE_POOL_SIZE })
		const exploreIds = data.map(course => course.id).filter(id => !props.basketIds.includes(id))
		if (exploreIds.length > 0) {
			const response = await postOptimize({
				course_ids: props.basketIds,
				explore_course_ids: exploreIds,
				constraints: props.constraints,
				mode: 'explore'
			})
			results.value = response.explore_results ?? []
		}
		hasRun.value = true
	} catch {
		error.value = t('components.optimizer.CourseExplorer.error')
	} finally {
		loading.value = false
	}
}
</script>

<template>
	<div class="border-t border-(--insis-border)">
		<!-- Collapsible header -->
		<button
			type="button"
			class="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-sm font-medium text-(--insis-text) hover:bg-(--insis-surface-2)"
			:aria-expanded="expanded"
			aria-controls="course-explorer-panel"
			@click="expanded = !expanded"
		>
			<span class="flex items-center gap-2">
				<IconSparkles class="h-3.5 w-3.5 text-(--insis-link)" aria-hidden="true" />
				{{ t('components.optimizer.CourseExplorer.title') }}
			</span>
			<IconChevronDown :class="['h-4 w-4 text-(--insis-text-3) transition-transform duration-200', expanded && 'rotate-180']" aria-hidden="true" />
		</button>

		<div v-if="expanded" id="course-explorer-panel" class="px-4 pt-1 pb-5">
			<!-- No study plan set up -->
			<p v-if="!hasStudyPlan" class="text-sm text-(--insis-text-3)">
				{{ t('components.optimizer.CourseExplorer.noStudyPlan') }}
			</p>

			<template v-else>
				<!-- Group picker -->
				<div v-if="groupFacets.length > 1" class="mb-2">
					<p class="mb-2 text-xs text-(--insis-text-2)">{{ t('components.optimizer.CourseExplorer.pickGroup') }}</p>
					<div class="flex flex-wrap gap-1.5">
						<button
							v-for="{ value: g, count } in groupFacets"
							:key="String(g)"
							type="button"
							:class="['insis-chip', selectedGroup === g && 'insis-chip-active']"
							:aria-pressed="selectedGroup === g"
							@click="selectGroup(g as InSISStudyPlanCourseGroup)"
						>
							{{ t(`components.optimizer.CourseExplorer.groups.${g}`) }}
							<span class="ml-0.5 text-(--insis-text-3)">({{ count }})</span>
						</button>
					</div>
				</div>

				<!-- Category picker -->
				<div class="mb-3">
					<p class="mb-2 text-xs text-(--insis-text-2)">{{ t('components.optimizer.CourseExplorer.pickCategory') }}</p>
					<div class="flex flex-wrap gap-1.5">
						<button
							v-for="{ value: cat, count } in categories"
							:key="String(cat)"
							type="button"
							:class="['insis-chip', selectedCategory === cat && 'insis-chip-active']"
							:aria-pressed="selectedCategory === cat"
							@click="selectCategory(cat as InSISStudyPlanCourseCategory)"
						>
							{{ t(`components.optimizer.CourseExplorer.categories.${cat}`) }}
							<span class="ml-0.5 text-(--insis-text-3)">({{ count }})</span>
						</button>
					</div>
				</div>

				<!-- Find fits CTA -->
				<div class="mb-4 flex items-center gap-3">
					<button type="button" class="insis-btn insis-btn-secondary" :disabled="!selectedCategory || loading" @click="findFits">
						<IconLoaderCircle v-if="loading" class="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
						{{ loading ? t('components.optimizer.CourseExplorer.searching') : t('components.optimizer.CourseExplorer.findFits') }}
					</button>
					<p v-if="!selectedCategory" class="text-xs text-(--insis-text-3)">
						{{ t('components.optimizer.CourseExplorer.selectCategoryFirst') }}
					</p>
				</div>

				<!-- Error -->
				<p v-if="error" class="mb-3 text-xs text-(--insis-danger)">{{ error }}</p>

				<!-- Results -->
				<template v-if="hasRun">
					<p v-if="results.length === 0" class="text-sm text-(--insis-text-3)">
						{{ t('components.optimizer.CourseExplorer.noCourses') }}
					</p>

					<div v-else class="flex flex-col gap-2">
						<p class="mb-1 text-xs text-(--insis-text-3)">
							{{ t('components.optimizer.CourseExplorer.resultsTitle', { fits: fits.length, total: results.length }) }}
						</p>

						<div
							v-for="(r, i) in fits"
							:key="r.course_id"
							class="rounded border border-(--insis-border) bg-(--insis-surface) p-3 transition-colors hover:border-(--insis-border-mid)"
						>
							<!-- Course header row -->
							<div class="mb-2 flex items-start justify-between gap-2">
								<div class="flex min-w-0 items-center gap-2">
									<span class="shrink-0 rounded bg-(--insis-surface-2) px-1.5 py-0.5 text-xs font-bold text-(--insis-text-2) tabular-nums">
										#{{ i + 1 }}
									</span>
									<span class="shrink-0 text-xs font-medium text-(--insis-text)">{{ r.course_ident }}</span>
									<span class="truncate text-xs text-(--insis-text-2)" :title="r.course_title">{{ r.course_title }}</span>
								</div>
								<span v-if="r.ects" class="shrink-0 text-xs text-(--insis-text-3)">{{ r.ects }} ECTS</span>
							</div>

							<template v-if="r.best_candidate">
								<MiniTimetable :units="r.best_candidate.units" class="w-full" />
								<div class="mt-2 flex items-end justify-between gap-2">
									<CandidateFit :candidate="r.best_candidate" />
									<button type="button" class="insis-btn insis-btn-primary shrink-0" @click="emit('apply', r)">
										{{ t('components.optimizer.CourseExplorer.preview') }}
									</button>
								</div>
							</template>
						</div>
					</div>
				</template>
			</template>
		</div>
	</div>
</template>
