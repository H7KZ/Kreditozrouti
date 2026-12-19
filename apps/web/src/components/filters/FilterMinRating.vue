<script setup lang="ts">
import { computed } from 'vue'
import { useCoursesStore, useFiltersStore } from '@web/stores'
import { formatRating } from '@web/utils/rating'
import { useI18n } from 'vue-i18n'

/** Lowest Studolog rating to show. Ratings run from 1 to 5, and most courses sit above 3. */
const MIN_SCORES = [3, 3.5, 4, 4.5]

const { locale } = useI18n()
const coursesStore = useCoursesStore()
const filtersStore = useFiltersStore()

const selected = computed(() => filtersStore.filters.studolog_min_score)
const isShown = computed(() => selected.value !== undefined || (coursesStore.facets.studolog_difficulties?.length ?? 0) > 0)

function toggle(score: number) {
	filtersStore.setFilter('studolog_min_score', selected.value === score ? undefined : score)
	coursesStore.fetchCourses()
}
</script>

<template>
	<fieldset v-if="isShown" class="mb-3 border-b border-(--insis-border-light) pb-3">
		<legend class="insis-label">{{ $t('components.filters.FilterMinRating.title') }}</legend>
		<div class="flex flex-wrap gap-1.5">
			<button
				v-for="score in MIN_SCORES"
				:key="score"
				type="button"
				:aria-pressed="selected === score"
				:aria-label="$t('components.filters.FilterMinRating.atLeast', { score: formatRating(score, locale) })"
				:class="['insis-chip h-7', selected === score && 'insis-chip-active']"
				@click="toggle(score)"
			>
				{{ formatRating(score, locale) }}+
			</button>
		</div>
		<p class="mt-1.5 text-[11px] text-(--insis-text-3)">{{ $t('components.filters.FilterMinRating.hint') }}</p>
	</fieldset>
</template>
