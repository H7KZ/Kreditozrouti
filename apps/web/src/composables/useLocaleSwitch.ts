import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import analytics from '@web/analytics'

/** Switches the interface language and, on a guide page, opens the same page in that language. */
export function useLocaleSwitch() {
	const { locale, availableLocales } = useI18n()
	const route = useRoute()
	const router = useRouter()

	function setLocale(next: string) {
		const docsPrefix = `/docs/${locale.value}/`
		locale.value = next
		localStorage.setItem('locale', next)
		analytics.track('language_changed', { language: next })

		if (route.path.startsWith(docsPrefix)) void router.push(`/docs/${next}/${route.path.slice(docsPrefix.length)}`)
	}

	return { locale, availableLocales, setLocale }
}
