<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { useStudologStats } from '@web/composables'
import IconStar from '~icons/lucide/star'

interface Props {
	ident: string
	/** Show a dash for an unrated course. Off on cards, where an empty place needs no filler. */
	placeholder?: boolean
}

const props = defineProps<Props>()

const root = useTemplateRef<HTMLElement>('root')
const { isLoaded, scoreLabel, difficultyLabel } = useStudologStats(() => props.ident, root)
</script>

<template>
	<!-- Keeps a size while empty: an element without one never counts as visible. -->
	<span ref="root" class="inline-flex min-h-4 min-w-px items-center gap-1.5 whitespace-nowrap">
		<span v-if="scoreLabel" class="inline-flex items-center gap-0.5 font-medium text-(--insis-text)">
			<IconStar class="h-3 w-3 fill-current text-(--insis-warning)" aria-hidden="true" />
			<span class="sr-only">{{ $t('components.courses.CourseRowExpanded.studologScore') }}:</span>
			{{ scoreLabel }}
		</span>
		<span v-if="difficultyLabel">{{ difficultyLabel }}</span>
		<template v-if="placeholder && !scoreLabel && !difficultyLabel">
			<span v-if="isLoaded" :title="$t('components.courses.CourseTable.studologNone')">-</span>
			<span v-else class="h-2 w-8 animate-pulse rounded bg-(--insis-border-light) motion-reduce:animate-none" aria-hidden="true" />
		</template>
	</span>
</template>
