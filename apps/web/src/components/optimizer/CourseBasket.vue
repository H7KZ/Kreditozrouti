<script setup lang="ts">
import type { CourseWithRelationsDTO } from '@kreditozrouti/types'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCourseLabels, useDebouncedFn } from '@web/composables'
import { fetchCourses } from '@web/services'
import { useFiltersStore, useWizardStore } from '@web/stores'
import IconLoaderCircle from '~icons/lucide/loader-circle'
import IconPlus from '~icons/lucide/plus'
import IconX from '~icons/lucide/x'

const ids = defineModel<number[]>({ required: true })
const emit = defineEmits<{ 'update:ects': [total: number] }>()

const { t } = useI18n()
const { getCourseTitle } = useCourseLabels()
const filtersStore = useFiltersStore()
const wizardStore = useWizardStore()

const search = ref('')
const open = ref(false)
const searching = ref(false)
const suggestions = ref<CourseWithRelationsDTO[]>([])
const known = ref(new Map<number, CourseWithRelationsDTO>())

const courses = computed(() => ids.value.map(id => known.value.get(id)).filter(c => c !== undefined))

// The basket also changes from the course list and the timetable, which know only the ids.
watch(
	ids,
	async value => {
		const missing = value.filter(id => !known.value.has(id))
		if (missing.length === 0) return
		const { data } = await fetchCourses({ ids: missing, limit: missing.length })
		data.forEach(course => known.value.set(course.id, course))
		// A course that no longer exists would otherwise be sent to the optimizer without being shown here.
		const found = new Set(data.map(course => course.id))
		if (missing.some(id => !found.has(id))) ids.value = ids.value.filter(id => known.value.has(id))
	},
	{ immediate: true, deep: true }
)

watch(
	courses,
	value =>
		emit(
			'update:ects',
			value.reduce((sum, course) => sum + (course.ects ?? 0), 0)
		),
	{ immediate: true }
)

const runSearch = useDebouncedFn(async (query: string) => {
	if (!query) return
	searching.value = true
	try {
		const { data } = await fetchCourses({
			title: query,
			study_plan_ids: wizardStore.studyPlanIds.length > 0 ? wizardStore.studyPlanIds : undefined,
			semesters: filtersStore.filters.semesters?.length ? filtersStore.filters.semesters : undefined,
			years: filtersStore.filters.years?.length ? filtersStore.filters.years : undefined,
			limit: 8
		})
		// An answer to an older query would replace the suggestions for what is typed now.
		if (query === search.value.trim()) suggestions.value = data.filter(course => !ids.value.includes(course.id))
	} finally {
		searching.value = false
	}
}, 250)

watch(search, query => {
	if (!query.trim()) suggestions.value = []
	open.value = true
	runSearch(query.trim())
})

function add(course: CourseWithRelationsDTO) {
	known.value.set(course.id, course)
	ids.value = [...ids.value, course.id]
	search.value = ''
	suggestions.value = []
}

function closeWhenLeft(event: FocusEvent) {
	if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) open.value = false
}
</script>

<template>
	<section class="flex flex-col gap-2 p-4">
		<h2 class="text-sm font-semibold text-(--insis-text)">{{ t('components.optimizer.CourseBasket.title') }}</h2>

		<ul v-if="courses.length > 0" class="flex flex-col gap-1">
			<li v-for="course in courses" :key="course.id" class="flex items-center gap-2 rounded bg-(--insis-surface-2) py-1 pr-1 pl-2 text-sm">
				<span class="shrink-0 font-medium text-(--insis-text)">{{ course.ident }}</span>
				<span class="min-w-0 flex-1 truncate text-xs text-(--insis-text-2)" :title="getCourseTitle(course)">{{ getCourseTitle(course) }}</span>
				<span v-if="course.ects" class="shrink-0 text-xs text-(--insis-text-3)">{{ course.ects }} ECTS</span>
				<button
					type="button"
					class="insis-icon-btn shrink-0 hover:text-(--insis-danger)!"
					:aria-label="`${t('common.remove')} ${course.ident}`"
					@click="ids = ids.filter(id => id !== course.id)"
				>
					<IconX class="h-4 w-4" aria-hidden="true" />
				</button>
			</li>
		</ul>
		<p v-else class="text-xs text-(--insis-text-2)">{{ t('components.optimizer.CourseBasket.empty') }}</p>

		<div class="relative" @focusout="closeWhenLeft" @keydown.esc="open = false">
			<div class="relative">
				<IconLoaderCircle
					v-if="searching"
					class="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 animate-spin text-(--insis-text-3)"
					aria-hidden="true"
				/>
				<IconPlus v-else class="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-(--insis-text-3)" aria-hidden="true" />
				<input
					v-model="search"
					type="search"
					autocomplete="off"
					class="insis-input pl-9"
					:placeholder="t('components.optimizer.CourseBasket.searchPlaceholder')"
					:aria-label="t('components.optimizer.CourseBasket.searchPlaceholder')"
					@focus="open = true"
				/>
			</div>
			<!-- Safari gives a pressed button no focus, so the field would lose it and the list would close before the click. -->
			<ul
				v-if="open && suggestions.length > 0"
				class="absolute z-30 mt-1 w-full overflow-hidden rounded border border-(--insis-border) bg-(--insis-surface) shadow-(--insis-shadow-lg)"
				@mousedown.prevent
			>
				<li v-for="course in suggestions" :key="course.id">
					<button
						type="button"
						class="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm hover:bg-(--insis-surface-2) focus-visible:bg-(--insis-surface-2) focus-visible:outline-none"
						@click="add(course)"
					>
						<span class="shrink-0 font-medium text-(--insis-text)">{{ course.ident }}</span>
						<span class="min-w-0 flex-1 truncate text-xs text-(--insis-text-2)">{{ getCourseTitle(course) }}</span>
						<span v-if="course.ects" class="shrink-0 text-xs text-(--insis-text-3)">{{ course.ects }} ECTS</span>
					</button>
				</li>
			</ul>
		</div>
	</section>
</template>
