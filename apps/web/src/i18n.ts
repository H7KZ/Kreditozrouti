import { createI18n } from 'vue-i18n'
import messages from '@intlify/unplugin-vue-i18n/messages'
import { STORAGE_KEYS } from '@web/constants/storage'
import { loadText } from '@web/utils/localstorage'
import { czechPluralRule, datetimeFormats, numberFormats } from '@web/utils/pluralization.ts'

const savedLocale = loadText(STORAGE_KEYS.LOCALE)
const defaultLocale = savedLocale && ['cs', 'en'].includes(savedLocale) ? savedLocale : 'cs'

export const i18n = createI18n({
	locale: defaultLocale,
	fallbackLocale: 'en',
	messages,
	globalInjection: true,
	legacy: false,
	allowComposition: true,
	// Czech pluralization rules
	pluralRules: {
		cs: czechPluralRule
	},
	// Datetime formatting
	datetimeFormats,
	// Number formatting
	numberFormats
})
