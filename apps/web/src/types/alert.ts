export interface AlertButton {
	label: string
	variant?: 'primary' | 'secondary' | 'danger'
	action: () => void
}

export interface AlertOptions {
	type: 'info' | 'success' | 'warning' | 'error'
	title?: string
	description?: string
	buttons?: AlertButton[]
	/** Milliseconds until it goes away by itself. Without it the visitor closes it. */
	timeout?: number
}

export interface Alert extends AlertOptions {
	id: number
}
