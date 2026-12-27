type Setting = 'VITE_FARO_COLLECTOR_URL' | 'VITE_APP_VERSION' | 'VITE_APP_ENV' | 'VITE_UMAMI_WEBSITE_ID'

/**
 * A setting that can differ between containers of one build, empty when it is not set. It stands in the page and never in a
 * script: scripts are cached for good under a name made from their content.
 */
export function readSetting(name: Setting): string {
	return document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? ''
}
