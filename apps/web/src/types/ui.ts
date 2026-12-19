import { ViewMode } from '@web/types'

export type ColorScheme = 'light' | 'dark' | 'system'

export interface PersistedUIState {
	viewMode: ViewMode
	colorScheme: ColorScheme
}
