<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import AppHeader from '@web/components/common/AppHeader.vue'
import DocsSidebar from '@web/components/docs/DocsSidebar.vue'
import { useDocsNav } from '@web/composables/useDocsNav'

const { locale } = useI18n()
const route = useRoute()

const nav = useDocsNav(locale, () => route.path)
</script>

<template>
	<div class="flex min-h-screen flex-col bg-(--insis-bg)">
		<AppHeader />
		<div class="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 px-4 py-4 sm:px-6 lg:flex-row lg:gap-8 lg:py-8">
			<DocsSidebar :top-level="nav.topLevel" :sections="nav.sections" />
			<main
				id="main-content"
				class="prose prose-sm dark:prose-invert prose-headings:text-(--insis-text) prose-headings:font-semibold prose-p:text-(--insis-text-2) prose-a:text-(--insis-link) prose-strong:text-(--insis-text) prose-code:text-(--insis-text) prose-code:before:content-none prose-code:after:content-none prose-li:text-(--insis-text-2) w-full max-w-3xl min-w-0 flex-1"
			>
				<RouterView />
			</main>
		</div>
	</div>
</template>
