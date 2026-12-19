<script setup lang="ts">
import type { FacetItem } from '@kreditozrouti/types'
import { computed, ref, toRef } from 'vue'
import { useCourseLabels, useFacetFiltering } from '@web/composables'
import IconChevronDown from '~icons/lucide/chevron-down'
import IconSearch from '~icons/lucide/search'

/*
 * FilterCheckboxGroup
 * Reusable checkbox group for facet filtering.
 * Supports collapsible header, collapsible list and optional search.
 * Selected items are shown at the top, including items that may not be in current facets.
 * Refactored to use composables for filtering logic and label translation.
 */

// Composables
const { getLabel } = useCourseLabels()

interface Props {
	label: string
	hint?: string
	facets: FacetItem[]
	translations?: string
	selected: string[]
	searchable?: boolean
	maxVisible?: number
	ordered?: boolean
	defaultCollapsed?: boolean
}

interface Emits {
	(e: 'update:selected', values: string[]): void
}

const props = withDefaults(defineProps<Props>(), {
	searchable: false,
	maxVisible: 5,
	defaultCollapsed: false
})

const emit = defineEmits<Emits>()

// Use facet filtering composable
const { searchQuery, listExpanded, filterBySearch, getVisibleFacets, getHiddenCount, toggleListExpanded, isSelected, toggleSelection } = useFacetFiltering(
	toRef(props, 'facets'),
	toRef(props, 'selected'),
	{
		maxVisible: props.maxVisible,
		ordered: props.ordered
	}
)

/** Whether the entire filter group is collapsed */
const isCollapsed = ref(props.defaultCollapsed)

/** Get display label for a facet using translations or raw value */
function getDisplayLabel(facet: FacetItem): string {
	const value = String(facet.value)
	return props.translations ? getLabel(props.translations, value) : value
}

// Filter facets by search query (uses getDisplayLabel for matching)
const filteredFacets = filterBySearch(getDisplayLabel)

// Visible facets with pagination
const visibleFacets = getVisibleFacets(filteredFacets)

// Count of hidden items
const hiddenCount = getHiddenCount(filteredFacets, visibleFacets)

// Count of selected items in this group
const selectedCount = computed(() => props.selected.length)

function handleChange(value: unknown) {
	const newSelected = toggleSelection(value)
	emit('update:selected', newSelected)
}

function toggleCollapsed() {
	isCollapsed.value = !isCollapsed.value
}

function clearFilter() {
	emit('update:selected', [])
}

const isFiltering = computed(() => props.selected.length > 0)
</script>

<template>
	<div class="border-b border-(--insis-border-light) pb-3 last:border-b-0">
		<!-- Collapsible header -->
		<button
			type="button"
			class="-mx-1 flex w-full cursor-pointer items-center justify-between rounded-[3px] px-1 py-1 text-left transition-colors duration-100 hover:bg-(--insis-surface-2) focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--insis-blue)"
			:aria-expanded="!isCollapsed"
			@click="toggleCollapsed"
		>
			<span class="insis-label mb-0 flex items-center gap-1.5">
				{{ label }}
				<span
					v-if="selectedCount > 0"
					class="rounded-full bg-(--insis-blue) px-1.5 py-0.5 text-[10px] text-white"
					:aria-label="$t('components.filters.FilterPanel.activeFilterCount', { count: selectedCount })"
				>
					{{ selectedCount }}
				</span>
			</span>
			<IconChevronDown :class="['h-4 w-4 text-(--insis-text-3) transition-transform', { 'rotate-180': !isCollapsed }]" aria-hidden="true" />
		</button>

		<!-- Collapsible content -->
		<div v-show="!isCollapsed" class="mt-2 space-y-3">
			<p v-if="hint" class="text-xs text-(--insis-text-3)">{{ hint }}</p>

			<button v-if="isFiltering" type="button" class="cursor-pointer text-xs text-(--insis-link) hover:underline" @click="clearFilter">
				{{ $t('common.clearFilter') }}
			</button>

			<!-- Search input (if searchable) -->
			<div v-if="searchable" class="relative mb-2">
				<IconSearch class="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-(--insis-text-3)" aria-hidden="true" />
				<input
					v-model="searchQuery"
					type="text"
					class="insis-input py-1 pl-7 text-xs"
					:placeholder="$t('components.filters.FilterCheckboxGroup.searchPlaceholder')"
					:aria-label="$t('components.filters.FilterCheckboxGroup.searchPlaceholder')"
				/>
			</div>

			<!-- Empty state -->
			<div v-if="filteredFacets.length === 0" class="text-sm text-(--insis-text-3)">
				<span v-if="searchQuery">{{ $t('common.noResults') }}</span>
				<span v-else>{{ $t('common.noOptions') }}</span>
			</div>

			<!-- Checkbox list -->
			<div v-else class="space-y-1">
				<label v-for="facet in visibleFacets" :key="String(facet.value)" :class="['insis-checkbox-label', isSelected(facet.value) ? 'active' : '']">
					<input
						type="checkbox"
						class="insis-checkbox"
						:checked="isSelected(facet.value)"
						:aria-label="getDisplayLabel(facet)"
						@change="handleChange(facet.value)"
					/>
					<span class="flex-1 truncate text-sm">
						{{ getDisplayLabel(facet) }}
					</span>
					<span :class="['text-xs', facet.count === 0 ? 'text-(--insis-text-3) italic' : 'text-(--insis-text-3)']" aria-hidden="true">
						({{ facet.count }})
					</span>
				</label>
			</div>

			<!-- Show more button -->
			<button
				v-if="listExpanded || hiddenCount > 0"
				type="button"
				class="insis-btn-text mt-2 flex items-center gap-1 text-xs"
				:aria-expanded="listExpanded"
				@click="toggleListExpanded"
			>
				<IconChevronDown :class="['h-3 w-3 transition-transform', { 'rotate-180': listExpanded }]" aria-hidden="true" />
				{{ listExpanded ? $t('common.showLess') : $t('common.showMore', { count: hiddenCount }) }}
			</button>
		</div>
	</div>
</template>
