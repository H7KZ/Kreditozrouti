/// <reference types="vite/client" />
/// <reference types="unplugin-vue-i18n/messages" />
/// <reference types="unplugin-icons/types/vue" />

declare module '*.md' {
	import type { DefineComponent } from 'vue'
	const component: DefineComponent
	export default component
}

declare const APP_VERSION: string
