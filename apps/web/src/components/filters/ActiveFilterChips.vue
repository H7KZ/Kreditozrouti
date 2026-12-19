<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCourseLabels, useFilterFacets, useTimeUtils } from '@web/composables'
import { useSharedCourseStatusFilter } from '@web/composables/useCourseStatusFilter'
import { useCoursesStore, useFiltersStore } from '@web/stores'
import { formatRating } from '@web/utils/rating'
import IconX from '~icons/lucide/x'

/** Every filter that narrows the list, each removable with one click, so a short or empty list explains itself. */

const { t, locale } = useI18n()
const coursesStore = useCoursesStore()
const filtersStore = useFiltersStore()
const facets = useFilterFacets()
const { getLabel } = useCourseLabels()
const { formatTimeSelection } = useTimeUtils()
const { isFiltering: isFilteringByStatus } = useSharedCourseStatusFilter()

interface Chip {
	key: string
	label: string
	remove: () => void
}

const chips = computed<Chip[]>(() => {
	const { idents, title, search, include_times, exclude_times, studolog_min_score } = filtersStore.filters
	return [
		// Course codes picked through the timetable status are shown, and undone, in the bar above the list.
		...(isFilteringByStatus.value ? [] : (idents ?? [])).map(ident => ({
			key: `ident-${ident}`,
			label: ident,
			remove: () =>
				filtersStore.setFilter(
					'idents',
					(idents ?? []).filter(i => i !== ident)
				)
		})),
		...(title ? [{ key: 'title', label: `„${title}“`, remove: () => filtersStore.setFilter('title', '') }] : []),
		...(search ? [{ key: 'search', label: `„${search}“`, remove: () => filtersStore.setFilter('search', '') }] : []),
		...(include_times ?? []).map((time, index) => ({
			key: `include-${index}`,
			label: formatTimeSelection(time),
			remove: () => filtersStore.removeIncludeTime(index)
		})),
		...(exclude_times ?? []).map((time, index) => ({
			key: `exclude-${index}`,
			label: t('components.filters.ActiveFilterChips.except', { time: formatTimeSelection(time) }),
			remove: () => filtersStore.removeExcludeTime(index)
		})),
		...(studolog_min_score === undefined
			? []
			: [
					{
						key: 'studolog-min-score',
						label: t('components.filters.FilterMinRating.atLeast', { score: formatRating(studolog_min_score, locale.value) }),
						remove: () => filtersStore.setFilter('studolog_min_score', undefined)
					}
				]),
		...facets.value.flatMap(facet =>
			(facet.selected ?? []).map(value => ({
				key: `${facet.key}-${value}`,
				label: facet.translations ? getLabel(facet.translations, String(value)) : facet.key === 'ects' ? `${value} ECTS` : String(value),
				remove: () => facet.set((facet.selected ?? []).filter(v => v !== value).map(String))
			}))
		)
	]
})

function remove(chip: Chip) {
	chip.remove()
	coursesStore.fetchCourses()
}
</script>

<template>
	<ul v-if="chips.length > 0" class="mb-3 flex flex-wrap items-center gap-1.5" :aria-label="$t('components.filters.ActiveFilterChips.label')">
		<li v-for="chip in chips" :key="chip.key" class="max-w-full">
			<button
				type="button"
				class="insis-chip insis-chip-active h-7 max-w-full pr-2"
				:aria-label="$t('components.filters.ActiveFilterChips.remove', { filter: chip.label })"
				@click="remove(chip)"
			>
				<span class="truncate">{{ chip.label }}</span>
				<IconX class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
			</button>
		</li>
		<li v-if="chips.length > 1">
			<button type="button" class="insis-btn-text h-7 px-1" @click="coursesStore.resetFilters">{{ $t('pages.courses.clearFilters') }}</button>
		</li>
	</ul>
</template>
