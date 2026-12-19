<script setup lang="ts">
import { DialogClose, DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, DialogTrigger } from 'reka-ui'
import { ref } from 'vue'
import DocsNavList from '@web/components/docs/DocsNavList.vue'
import type { NavItem, NavSection } from '@web/composables/useDocsNav'
import IconList from '~icons/lucide/list'
import IconX from '~icons/lucide/x'

defineProps<{
	topLevel: NavItem[]
	sections: NavSection[]
}>()

const open = ref(false)
</script>

<template>
	<div class="lg:w-56 lg:shrink-0">
		<DialogRoot v-model:open="open">
			<DialogTrigger class="insis-btn insis-btn-secondary lg:hidden">
				<IconList class="h-4 w-4" aria-hidden="true" />
				{{ $t('guide.contents') }}
			</DialogTrigger>
			<DialogPortal>
				<DialogOverlay class="fixed inset-0 z-40 bg-black/40 lg:hidden" />
				<DialogContent
					class="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] overflow-y-auto bg-(--insis-surface) p-4 shadow-xl focus:outline-none lg:hidden"
					:aria-describedby="undefined"
				>
					<div class="mb-3 flex items-center justify-between">
						<DialogTitle class="px-2 text-base font-semibold text-(--insis-text)">{{ $t('guide.contents') }}</DialogTitle>
						<DialogClose class="insis-icon-btn" :aria-label="$t('common.close')"><IconX class="h-5 w-5" aria-hidden="true" /></DialogClose>
					</div>
					<DocsNavList :top-level="topLevel" :sections="sections" @navigate="open = false" />
				</DialogContent>
			</DialogPortal>
		</DialogRoot>

		<nav class="sticky top-8 hidden max-h-[calc(100vh-4rem)] overflow-y-auto lg:block" :aria-label="$t('guide.contents')">
			<DocsNavList :top-level="topLevel" :sections="sections" />
		</nav>
	</div>
</template>
