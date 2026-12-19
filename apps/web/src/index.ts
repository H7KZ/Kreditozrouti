import App from '@web/App.vue'
import { i18n } from '@web/i18n'
import '@web/index.css'
import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import { routes } from 'vue-router/auto-routes'
import { createPinia } from 'pinia'
import { createHead } from '@unhead/vue/client'
import faro from '@web/faro'
import { useAlertsStore, useCoursesStore, useFeedbackStore, useScheduleSlotsStore, useTimetableStore, useUIStore, useWizardStore } from '@web/stores'

const app = createApp(App)
const head = createHead()

const router = createRouter({
	history: createWebHistory(),
	routes,
	scrollBehavior() {
		// resets scroll position to top on route change
		return { top: 0, left: 0 }
	}
})

// The inline script in index.html reloads after a page's files were lost; this makes it open the page that was asked for.
let failedTarget: string | undefined
router.onError((_error, to) => (failedTarget = to.fullPath))
router.afterEach(() => (failedTarget = undefined))
window.addEventListener('asset-recovery:reload', () => {
	if (failedTarget) history.replaceState(history.state, '', failedTarget)
})

const pinia = createPinia()

// Initialise Faro browser telemetry (no-op if VITE_FARO_COLLECTOR_URL is unset)
faro.init(app)

app.use(router)
app.use(i18n)
app.use(pinia)
app.use(head)

useAlertsStore()
useCoursesStore()
useScheduleSlotsStore().hydrate()
useTimetableStore().hydrate()
useUIStore().hydrate()
useWizardStore().hydrate()
useFeedbackStore().recordVisit()

app.mount('#app')

export { app, i18n, pinia, router }
