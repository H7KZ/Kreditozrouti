// @vitest-environment jsdom
import { createApp, h } from 'vue'
import { createI18n } from 'vue-i18n'
import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { useCoursesStore } from '@web/stores/courses.store'
import { useFilterFacets } from './useFilterFacets'

const { i18n } = vi.hoisted(() => ({ i18n: { i18n: { global: { t: (key: string) => key, locale: { value: 'cs' } } } } }))
vi.mock('@web/index', () => i18n)
vi.mock('@web/i18n', () => ({ ...i18n, default: i18n.i18n }))
vi.mock('@web/analytics', () => ({ default: { track: vi.fn() } }))

it('offers what courses have, and not that InSIS states nothing', () => {
	let shown: unknown
	const app = createApp({
		setup() {
			const count = 2
			useCoursesStore().facets.modes_of_completion = ['exam', 'not_stated'].map(value => ({ value, count }))
			useCoursesStore().facets.assessment_methods = ['not_stated', 'activity'].map(value => ({ value, count }))
			const facets = useFilterFacets().value
			shown = ['modes_of_completion', 'assessment_methods'].map(name => facets.find(({ key }) => key === name)?.facets)
			return () => h('div')
		}
	})
	app.use(createPinia())
		.use(createI18n({ legacy: false, missingWarn: false, fallbackWarn: false }))
		.mount(document.createElement('div'))
	app.unmount()
	expect(shown).toEqual([[{ value: 'exam', count: 2 }], [{ value: 'activity', count: 2 }]])
})
