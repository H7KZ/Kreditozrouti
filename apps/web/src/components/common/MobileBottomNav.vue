<script setup lang="ts">
import { useFiltersStore, useUIStore } from '@web/stores'
import IconCalendar from '~icons/lucide/calendar'
import IconFunnel from '~icons/lucide/funnel'
import IconSparkles from '~icons/lucide/sparkles'
import IconTable from '~icons/lucide/table'

const uiStore = useUIStore()
const filtersStore = useFiltersStore()

const VIEWS = [
	{ mode: 'list', label: 'pages.courses.courseListShort', icon: IconTable },
	{ mode: 'timetable', label: 'pages.courses.myTimetable', icon: IconCalendar },
	{ mode: 'optimizer', label: 'pages.courses.optimizer', icon: IconSparkles }
] as const

const ITEM =
	'flex min-w-0 flex-1 cursor-pointer flex-col items-center gap-1 px-1 pt-2 pb-1 text-xs leading-tight font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--insis-blue)'
</script>

<template>
	<nav
		class="fixed inset-x-0 bottom-0 z-40 flex border-t border-(--insis-border) bg-(--insis-surface) pb-[max(0.5rem,env(safe-area-inset-bottom))]"
		:aria-label="$t('common.mainNavigation')"
	>
		<button
			v-for="view in VIEWS"
			:key="view.mode"
			type="button"
			:class="[ITEM, uiStore.viewMode === view.mode ? 'text-(--insis-link)' : 'text-(--insis-text-3)']"
			:aria-current="uiStore.viewMode === view.mode ? 'page' : undefined"
			@click="uiStore.setViewMode(view.mode)"
		>
			<component :is="view.icon" class="h-5 w-5" aria-hidden="true" />
			<span class="max-w-full truncate">{{ $t(view.label) }}</span>
		</button>

		<button type="button" :class="[ITEM, 'text-(--insis-text-3)']" aria-haspopup="dialog" @click="uiStore.mobileFilterOpen = true">
			<span class="relative">
				<IconFunnel class="h-5 w-5" aria-hidden="true" />
				<span
					v-if="filtersStore.activeFilterCount > 0"
					class="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-(--insis-blue) px-1 text-[10px] text-white"
				>
					{{ filtersStore.activeFilterCount }}
				</span>
			</span>
			<span class="max-w-full truncate">{{ $t('common.filters') }}</span>
		</button>
	</nav>
</template>
