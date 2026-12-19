<script setup lang="ts">
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { useI18n } from 'vue-i18n'
import IconX from '~icons/lucide/x'

/*
 * The one modal shell of the app: focus trap and return, Escape, background scroll lock and labelling come from
 * reka-ui. On phones it is a sheet at the bottom of the screen.
 */

interface Props {
	title: string
	description?: string
	size?: 'sm' | 'md' | 'lg' | 'xl'
}

withDefaults(defineProps<Props>(), { description: undefined, size: 'md' })
const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()

/** Focuses the element marked `data-autofocus` instead of the close button, which is first in the DOM. */
function focusFirstField(event: Event) {
	const target = (event.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[data-autofocus]')
	if (!target) return
	event.preventDefault()
	target.focus()
}

const SIZES = { sm: 'sm:max-w-sm', md: 'sm:max-w-md', lg: 'sm:max-w-2xl', xl: 'sm:max-w-5xl' }
</script>

<template>
	<DialogRoot v-model:open="open">
		<DialogPortal>
			<DialogOverlay class="fixed inset-0 z-50 bg-black/50" />
			<DialogContent
				:class="[
					'fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] w-full flex-col rounded-t-lg border border-(--insis-border) bg-(--insis-surface) shadow-(--insis-shadow-lg) focus:outline-none',
					'sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-h-[85dvh] sm:w-[calc(100%-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-lg',
					SIZES[size]
				]"
				@open-auto-focus="focusFirstField"
				v-bind="description ? {} : { 'aria-describedby': undefined }"
			>
				<header class="flex shrink-0 items-start justify-between gap-4 border-b border-(--insis-border) px-4 py-3">
					<div class="min-w-0">
						<DialogTitle class="text-base font-semibold text-(--insis-text)">{{ title }}</DialogTitle>
						<DialogDescription v-if="description" class="mt-0.5 text-xs text-(--insis-text-2)">{{ description }}</DialogDescription>
					</div>
					<button type="button" class="insis-icon-btn -mr-1.5 shrink-0" :aria-label="t('common.close')" @click="open = false">
						<IconX class="h-5 w-5" aria-hidden="true" />
					</button>
				</header>

				<div class="min-h-0 flex-1 overflow-y-auto p-4">
					<slot />
				</div>

				<footer
					v-if="$slots.footer"
					class="flex shrink-0 flex-col-reverse gap-2 border-t border-(--insis-border) px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end"
				>
					<slot name="footer" />
				</footer>
			</DialogContent>
		</DialogPortal>
	</DialogRoot>
</template>
