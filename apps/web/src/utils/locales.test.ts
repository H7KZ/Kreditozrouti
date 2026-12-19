/// <reference types="node" />
import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

type Messages = { [key: string]: string | Messages }

function flatten(messages: Messages, prefix = ''): Record<string, string> {
	return Object.assign(
		{},
		...Object.entries(messages).map(([key, value]) => (typeof value === 'string' ? { [prefix + key]: value } : flatten(value, `${prefix}${key}.`)))
	)
}

const placeholders = (message: string) => [...new Set([...message.matchAll(/\{(\w+)\}/g)].map(match => match[1]))].sort()

const src = fileURLToPath(new URL('../', import.meta.url))
// Read from disk, because the i18n plugin compiles an imported locale into functions.
const readLocale = (locale: string) => flatten(JSON.parse(readFileSync(`${src}locales/${locale}.json`, 'utf8')) as Messages)

const czech = readLocale('cs')
const english = readLocale('en')

describe('locales', () => {
	it('contain every key the code asks for by its full name', () => {
		const used = globSync('**/*.{vue,ts}', { cwd: src }).flatMap(file =>
			[...readFileSync(src + file, 'utf8').matchAll(/(?<![\w.])\$?t\(\s*'([\w.-]+)'/g)].map(match => match[1] ?? '')
		)
		expect([...new Set(used)].filter(key => !(key in english))).toEqual([])
	})

	it('have the same keys', () => {
		expect(Object.keys(czech).sort()).toEqual(Object.keys(english).sort())
	})

	it('use the same placeholders', () => {
		const different = Object.keys(czech).filter(key => placeholders(czech[key] ?? '').join() !== placeholders(english[key] ?? '').join())
		expect(different).toEqual([])
	})

	it('give every counted Czech message its three plural forms', () => {
		const wrong = Object.entries(czech).filter(([, message]) => message.includes(' | ') && message.split(' | ').length !== 3)
		expect(wrong).toEqual([])
	})

	it('address the student informally in Czech', () => {
		const formal = Object.entries(czech).filter(([, message]) =>
			/(?<!\p{L})(?:jste|vám|vás|váš|vaš|vaše|vašeho|vašemu|vaši|vašim|vašich|máte|vyberte|klikněte|zkuste)(?!\p{L})/iu.test(message)
		)
		expect(formal).toEqual([])
	})
})
