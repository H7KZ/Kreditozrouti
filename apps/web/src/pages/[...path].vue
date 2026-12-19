<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useSeoMeta } from '@unhead/vue'
import AppHeader from '@web/components/common/AppHeader.vue'

const { t } = useI18n()

useSeoMeta({ title: () => `${t('pages.notFound.title')} – Kreditožrouti`, robots: 'noindex' })
</script>

<template>
	<div class="flex min-h-screen flex-col bg-(--insis-bg)">
		<AppHeader />
		<main id="main-content" class="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-24 text-center">
			<h1 class="text-lg font-semibold text-(--insis-text)">{{ $t('pages.notFound.title') }}</h1>
			<p class="text-sm text-(--insis-text-2)">{{ $t('pages.notFound.description') }}</p>
			<RouterLink to="/" class="insis-btn insis-btn-primary">{{ $t('pages.notFound.home') }}</RouterLink>
		</main>
	</div>
</template>
