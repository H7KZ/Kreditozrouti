<script setup lang="ts">
import type { ColorScheme } from '@web/types'
import {
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuPortal,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuRoot,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from 'reka-ui'
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import BugReportDialog from '@web/components/common/BugReportDialog.vue'
import { useLocaleSwitch } from '@web/composables'
import { useUIStore } from '@web/stores'
import IconBookOpen from '~icons/lucide/book-open'
import IconBug from '~icons/lucide/bug'
import IconFileText from '~icons/lucide/file-text'
import IconInfo from '~icons/lucide/info'
import IconMenu from '~icons/lucide/menu'

/** Theme, language, help and bug reports in one menu. Page actions go into the slot, above them. */

const uiStore = useUIStore()
const { locale, availableLocales, setLocale } = useLocaleSwitch()

const SCHEMES: ColorScheme[] = ['system', 'light', 'dark']
const bugReportOpen = ref(false)
</script>

<template>
	<DropdownMenuRoot :modal="false">
		<DropdownMenuTrigger class="insis-icon-btn" :aria-label="$t('common.menu')">
			<IconMenu class="h-5 w-5" aria-hidden="true" />
		</DropdownMenuTrigger>
		<DropdownMenuPortal>
			<DropdownMenuContent
				align="end"
				:side-offset="6"
				:collision-padding="8"
				class="z-50 w-60 rounded-[5px] border border-(--insis-border) bg-(--insis-surface) p-1 text-(--insis-text) shadow-(--insis-shadow-lg)"
			>
				<template v-if="$slots.default">
					<slot />
					<DropdownMenuSeparator class="my-1 h-px bg-(--insis-border) sm:hidden" />
				</template>

				<DropdownMenuItem as-child>
					<RouterLink :to="`/docs/${locale}/getting-started`" class="insis-menu-item">
						<IconBookOpen class="h-4 w-4 shrink-0" aria-hidden="true" />
						{{ $t('footer.links.guide') }}
					</RouterLink>
				</DropdownMenuItem>
				<DropdownMenuItem class="insis-menu-item" @select="bugReportOpen = true">
					<IconBug class="h-4 w-4 shrink-0" aria-hidden="true" />
					{{ $t('bugReport.open') }}
				</DropdownMenuItem>
				<DropdownMenuItem as-child>
					<RouterLink to="/about" class="insis-menu-item">
						<IconInfo class="h-4 w-4 shrink-0" aria-hidden="true" />
						{{ $t('footer.links.about') }}
					</RouterLink>
				</DropdownMenuItem>
				<DropdownMenuItem as-child>
					<RouterLink :to="`/docs/${locale}/legal/privacy`" class="insis-menu-item">
						<IconFileText class="h-4 w-4 shrink-0" aria-hidden="true" />
						{{ $t('footer.links.compliance') }}
					</RouterLink>
				</DropdownMenuItem>

				<DropdownMenuSeparator class="my-1 h-px bg-(--insis-border)" />
				<DropdownMenuLabel class="px-2 pt-1 pb-0.5 text-xs text-(--insis-text-3)">{{ $t('theme.label') }}</DropdownMenuLabel>
				<DropdownMenuRadioGroup
					class="flex gap-1 p-1"
					:model-value="uiStore.colorScheme"
					@update:model-value="value => uiStore.setColorScheme(value as ColorScheme)"
				>
					<DropdownMenuRadioItem v-for="scheme in SCHEMES" :key="scheme" :value="scheme" class="insis-menu-choice" @select.prevent>
						{{ $t(`theme.short.${scheme}`) }}
					</DropdownMenuRadioItem>
				</DropdownMenuRadioGroup>

				<DropdownMenuLabel class="px-2 pt-1 pb-0.5 text-xs text-(--insis-text-3)">{{ $t('common.language') }}</DropdownMenuLabel>
				<DropdownMenuRadioGroup class="flex gap-1 p-1" :model-value="locale" @update:model-value="value => setLocale(String(value))">
					<DropdownMenuRadioItem v-for="l in availableLocales" :key="l" :value="l" class="insis-menu-choice" :lang="l" @select.prevent>
						{{ l === 'cs' ? 'Čeština' : 'English' }}
					</DropdownMenuRadioItem>
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenuPortal>
	</DropdownMenuRoot>
	<BugReportDialog v-model:open="bugReportOpen" />
</template>
