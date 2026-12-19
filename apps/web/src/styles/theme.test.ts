/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../../../../packages/style/vars.css', import.meta.url), 'utf8')

function tokens(selector: string): Record<string, string> {
	const start = css.indexOf(`${selector} {`)
	const block = css.slice(start, css.indexOf('\n}', start))
	return Object.fromEntries([...block.matchAll(/--insis-([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name, value]))
}

function luminance(hex: string): number {
	const [r = 0, g = 0, b = 0] = [1, 3, 5].map(i => {
		const channel = parseInt(hex.slice(i, i + 2), 16) / 255
		return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
	})
	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
	const [dark = 0, light = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y)
	return (light + 0.05) / (dark + 0.05)
}

const light = tokens(':root')
const themes = { light, dark: { ...light, ...tokens('html.dark') } }

const TEXT = ['text', 'text-2', 'text-3', 'link']
const BACKGROUNDS = ['bg', 'surface', 'surface-2', 'blue-subtle']
const STATUS = [
	['success', 'success-light'],
	['warning', 'warning-light'],
	['danger', 'danger-light'],
	['link', 'blue-light']
]

describe.each(Object.entries(themes))('%s theme', (_name, theme) => {
	const pairs = [...TEXT.flatMap(text => BACKGROUNDS.map(background => [text, background])), ...STATUS]

	it.each(pairs)('keeps %s readable on %s', (text, background) => {
		expect(contrast(theme[text!]!, theme[background!]!)).toBeGreaterThanOrEqual(4.5)
	})

	it('keeps white text readable on buttons, also while hovered', () => {
		expect(contrast('#ffffff', theme.blue!)).toBeGreaterThanOrEqual(4.5)
		expect(contrast('#ffffff', theme['blue-dark']!)).toBeGreaterThanOrEqual(4.5)
	})
})
