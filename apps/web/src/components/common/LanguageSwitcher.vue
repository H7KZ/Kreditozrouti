<script setup lang="ts">
import { computed } from 'vue'
import { useLocaleSwitch } from '@web/composables'
import IconGlobe from '~icons/lucide/globe'

/** Names the language it switches to, in that language, so it can be found by someone who cannot read the page. */

const { locale, setLocale } = useLocaleSwitch()

const other = computed(() => (locale.value === 'cs' ? { code: 'en', name: 'English' } : { code: 'cs', name: 'Čeština' }))
</script>

<template>
	<button type="button" class="insis-menu-item w-auto!" :lang="other.code" @click="setLocale(other.code)">
		<IconGlobe class="h-4 w-4 shrink-0" aria-hidden="true" />
		{{ other.name }}
	</button>
</template>
