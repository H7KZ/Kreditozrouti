<script setup lang="ts">
import { DialogClose, DialogContent, DialogDescription, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { computed } from 'vue'
import FilterPanel from '@web/components/filters/FilterPanel.vue'
import { useCoursesStore, useUIStore } from '@web/stores'
import IconX from '~icons/lucide/x'

/** The filters on a phone. They apply as they are changed, so the button at the bottom only closes the sheet. */

const coursesStore = useCoursesStore()
const uiStore = useUIStore()

const open = computed({ get: () => uiStore.mobileFilterOpen, set: value => (uiStore.mobileFilterOpen = value) })

function showResults() {
	uiStore.switchToListView()
	open.value = false
}
</script>

<template>
	<DialogRoot v-model:open="open">
		<DialogPortal>
			<DialogContent class="fixed inset-0 z-50 flex flex-col bg-(--insis-surface) pt-[env(safe-area-inset-top)] focus:outline-none lg:hidden">
				<header class="flex shrink-0 items-center justify-between border-b border-(--insis-border) px-3 py-2">
					<DialogTitle class="text-base font-semibold text-(--insis-text)">{{ $t('common.filters') }}</DialogTitle>
					<DialogDescription class="sr-only">{{ $t('components.filters.FilterFullScreen.description') }}</DialogDescription>
					<DialogClose class="insis-icon-btn" :aria-label="$t('common.closeFilters')">
						<IconX class="h-5 w-5" aria-hidden="true" />
					</DialogClose>
				</header>
				<FilterPanel hide-title class="min-h-0 flex-1" />
				<footer class="shrink-0 border-t border-(--insis-border) p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
					<button type="button" class="insis-btn-primary h-11 w-full justify-center text-sm" @click="showResults">
						{{ $t('components.filters.FilterFullScreen.show', { count: coursesStore.pagination.total }) }}
					</button>
				</footer>
			</DialogContent>
		</DialogPortal>
	</DialogRoot>
</template>
