<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import type { NavItem, NavSection } from '@web/composables/useDocsNav'
import IconChevronDown from '~icons/lucide/chevron-down'

defineProps<{
	topLevel: NavItem[]
	sections: NavSection[]
}>()

const emit = defineEmits<{ navigate: [] }>()

const collapsed = ref<Record<string, boolean>>({})

function toggleSection(label: string) {
	collapsed.value[label] = !collapsed.value[label]
}
</script>

<template>
	<ul class="space-y-0.5">
		<li v-for="item in topLevel" :key="item.path">
			<RouterLink
				:to="item.path"
				:aria-current="item.active ? 'page' : undefined"
				@click="emit('navigate')"
				:class="[
					'block rounded px-2 py-1.5 text-sm transition-colors',
					item.active
						? 'bg-(--insis-blue-subtle) font-medium text-(--insis-link)'
						: 'text-(--insis-text-2) hover:bg-(--insis-surface-2) hover:text-(--insis-text)'
				]"
			>
				{{ item.title }}
			</RouterLink>
		</li>

		<li v-for="section in sections" :key="section.label" class="pt-3">
			<button
				type="button"
				class="flex w-full cursor-pointer items-center justify-between px-2 py-1 text-xs font-semibold tracking-wider text-(--insis-text-3) uppercase"
				:aria-expanded="!collapsed[section.label]"
				@click="toggleSection(section.label)"
			>
				{{ section.label }}
				<IconChevronDown aria-hidden="true" :class="['h-3.5 w-3.5 transition-transform', collapsed[section.label] && '-rotate-90']" />
			</button>
			<ul v-if="!collapsed[section.label]" class="mt-0.5 space-y-0.5">
				<li v-for="item in section.items" :key="item.path">
					<RouterLink
						:to="item.path"
						:aria-current="item.active ? 'page' : undefined"
						@click="emit('navigate')"
						:class="[
							'block rounded px-2 py-1.5 pl-4 text-sm transition-colors',
							item.active
								? 'bg-(--insis-blue-subtle) font-medium text-(--insis-link)'
								: 'text-(--insis-text-2) hover:bg-(--insis-surface-2) hover:text-(--insis-text)'
						]"
					>
						{{ item.title }}
					</RouterLink>
				</li>
			</ul>
		</li>
	</ul>
</template>
