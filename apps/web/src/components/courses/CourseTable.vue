<script setup lang="ts">
import type { CourseSortBy } from '@web/types'
import type { CourseWithRelationsDTO } from '@kreditozrouti/types'
import type { FitResult } from '@web/composables/useFitScore'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import CourseRow from '@web/components/courses/CourseRow.vue'
import CourseRowExpanded from '@web/components/courses/CourseRowExpanded.vue'
import CourseStatusIndicator from '@web/components/courses/CourseStatusIndicator.vue'
import StudologRating from '@web/components/courses/StudologRating.vue'
import { useCourseLabels, useScheduleSummary } from '@web/composables'

import { useCoursesStore, useFiltersStore, useTimetableStore } from '@web/stores'
import { getCoursePeriod } from '@web/utils/course'
import IconChevronDown from '~icons/lucide/chevron-down'
import IconChevronsUpDown from '~icons/lucide/chevrons-up-down'
import IconChevronUp from '~icons/lucide/chevron-up'

interface Props {
	fitScores?: Map<number, FitResult>
}

defineProps<Props>()

const { t } = useI18n()
const coursesStore = useCoursesStore()
const filtersStore = useFiltersStore()
const timetableStore = useTimetableStore()

const { getCompletionLabel, getCoursePeriodLabel, getFacultyLabel, getCourseTitle } = useCourseLabels()
const { getScheduleSummary } = useScheduleSummary()

const columns = computed(() => [
	{ key: 'ident', label: t('components.courses.CourseTable.columns.code'), sortable: true },
	{ key: 'title', label: t('components.courses.CourseTable.columns.title'), sortable: true },
	{ key: 'faculty', label: t('components.courses.CourseTable.columns.faculty'), sortable: true },
	{ key: 'ects', label: t('components.courses.CourseTable.columns.ects'), sortable: true },
	{ key: 'completion', label: t('components.courses.CourseTable.columns.completion'), sortable: false },
	{ key: 'studolog', label: 'Studolog', hint: t('components.courses.CourseTable.studologHint'), sortable: true },
	{ key: 'schedule', label: t('components.courses.CourseTable.columns.schedule'), sortable: false },
	{ key: 'actions', label: t('components.courses.CourseTable.columns.actions'), sortable: false }
])

const SORT_ICONS = { ascending: IconChevronUp, descending: IconChevronDown, none: IconChevronsUpDown }

/** `aria-sort` of a column; undefined where the column cannot be sorted or is not the sorted one. */
function sortState(key: string): 'ascending' | 'descending' | undefined {
	if (filtersStore.filters.sort_by !== key) return undefined
	return filtersStore.filters.sort_dir === 'desc' ? 'descending' : 'ascending'
}

function handleSort(key: CourseSortBy) {
	// The best rated courses are what people look for first.
	const first = key === 'studolog' ? 'desc' : 'asc'
	if (key === filtersStore.filters.sort_by) {
		if (filtersStore.filters.sort_dir === first) {
			filtersStore.filters.sort_dir = first === 'asc' ? 'desc' : 'asc'
		} else {
			filtersStore.filters.sort_by = undefined
			filtersStore.filters.sort_dir = undefined
		}
	} else {
		filtersStore.filters.sort_by = key
		filtersStore.filters.sort_dir = first
	}
	coursesStore.fetchCourses()
}

// Mobile card helpers (desktop rows are handled by CourseRow.vue)

function handleRowClick(courseId: number) {
	coursesStore.toggleCourseExpansion(courseId)
}

function isExpanded(courseId: number): boolean {
	return coursesStore.isCourseExpanded(courseId)
}

function getFacts(course: CourseWithRelationsDTO): string {
	return [
		course.faculty_id && getFacultyLabel(course.faculty_id),
		course.ects && `${course.ects} ECTS`,
		course.mode_of_completion && getCompletionLabel(course.mode_of_completion),
		!filtersStore.period && getCoursePeriodLabel(course)
	]
		.filter(Boolean)
		.join(' · ')
}

function getMobileBorderClass(course: CourseWithRelationsDTO): string {
	const status = timetableStore.getCourseStatus(course.id)?.status
	const hasConflict = status === 'conflict' || (!status && (course.units?.some(u => timetableStore.unitHasConflicts(u, getCoursePeriod(course))) ?? false))
	return hasConflict ? 'border-(--insis-danger-border)' : status !== undefined ? 'border-(--insis-blue-lighter)' : 'border-(--insis-border)'
}
</script>

<template>
	<div>
		<!-- Desktop table - hidden on mobile -->
		<div class="relative hidden overflow-x-auto sm:block">
			<table class="insis-table">
				<thead>
					<tr>
						<th
							v-for="col in columns"
							:key="col.key"
							:class="[col.key === 'ident' && 'w-24', col.key === 'ects' && 'w-16', col.key === 'actions' && 'w-10']"
							:title="col.hint"
							:aria-sort="sortState(col.key)"
						>
							<button
								v-if="col.sortable"
								type="button"
								class="-mx-1 flex w-full cursor-pointer items-center gap-1 rounded-[3px] px-1 text-left hover:text-(--insis-text) focus-visible:outline-2 focus-visible:outline-(--insis-blue)"
								@click="handleSort(col.key as CourseSortBy)"
							>
								{{ col.label }}
								<component :is="SORT_ICONS[sortState(col.key) ?? 'none']" class="h-3 w-3 shrink-0" aria-hidden="true" />
							</button>
							<span v-else-if="col.key === 'actions'" class="sr-only">{{ col.label }}</span>
							<template v-else>{{ col.label }}</template>
						</th>
					</tr>
				</thead>
				<tbody>
					<template v-if="coursesStore.courses.length === 0">
						<tr>
							<td :colspan="columns.length" class="py-8 text-center text-(--insis-text-3)">
								<template v-if="coursesStore.loading">
									<div class="insis-loading">
										<div class="insis-spinner" aria-hidden="true" />
									</div>
								</template>
								<template v-else>{{ $t('components.courses.CourseTable.noResults') }}</template>
							</td>
						</tr>
					</template>

					<template v-else>
						<CourseRow v-for="course in coursesStore.courses" :key="course.id" :course="course" :colspan="columns.length" :fit-scores="fitScores" />
					</template>
				</tbody>
			</table>
		</div>

		<!-- Mobile card list - hidden on sm+ -->
		<div class="flex flex-col gap-1.5 sm:hidden">
			<!-- Empty / loading -->
			<template v-if="coursesStore.courses.length === 0">
				<div class="py-8 text-center text-(--insis-text-3)">
					<template v-if="coursesStore.loading">
						<div class="insis-loading">
							<div class="insis-spinner" aria-hidden="true" />
						</div>
					</template>
					<template v-else>{{ $t('components.courses.CourseTable.noResults') }}</template>
				</div>
			</template>

			<!-- Course cards -->
			<template v-else>
				<template v-for="course in coursesStore.courses" :key="course.id">
					<!-- Card header -->
					<div
						:class="[
							'cursor-pointer rounded border bg-(--insis-surface) px-3 py-3 transition-colors focus-visible:outline-2 focus-visible:outline-(--insis-blue) active:bg-(--insis-surface-2)',
							getMobileBorderClass(course)
						]"
						role="button"
						:tabindex="0"
						:aria-expanded="isExpanded(course.id)"
						:aria-label="$t('components.courses.CourseTable.rowLabel', { code: course.ident, title: getCourseTitle(course) })"
						@click="handleRowClick(course.id)"
						@keydown.enter="handleRowClick(course.id)"
						@keydown.space.prevent="handleRowClick(course.id)"
					>
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0 flex-1">
								<!-- Code + title -->
								<div class="mb-0.5 flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
									<span class="shrink-0 text-[13px] font-bold text-(--insis-link)">{{ course.ident }}</span>
									<span class="min-w-0 text-[13px] font-medium text-(--insis-text)">{{ getCourseTitle(course) }}</span>
								</div>
								<!-- Faculty · ECTS · Completion -->
								<div class="text-xs text-(--insis-text-3)">{{ getFacts(course) }}</div>
								<!-- Schedule and rating -->
								<div class="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-(--insis-text-3)">
									<span v-if="getScheduleSummary(course.units) !== '-'">{{ getScheduleSummary(course.units) }}</span>
									<StudologRating :ident="course.ident" :title="$t('components.courses.CourseTable.studologHint')" />
								</div>
							</div>
							<!-- Status badges + chevron -->
							<div class="flex shrink-0 flex-col items-center gap-1">
								<CourseStatusIndicator :course="course" />
								<IconChevronDown
									:class="[
										'mt-auto h-3.5 w-3.5 text-(--insis-text-3) transition-transform duration-200',
										isExpanded(course.id) && 'rotate-180'
									]"
									aria-hidden="true"
								/>
							</div>
						</div>
					</div>

					<!-- Expanded panel -->
					<div v-if="isExpanded(course.id)" class="-mt-1 rounded border border-(--insis-blue-light) bg-(--insis-surface-2)">
						<CourseRowExpanded :course="course" />
					</div>
				</template>
			</template>
		</div>
	</div>
</template>
