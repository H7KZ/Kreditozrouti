import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import express from 'express'
import { resolveDiscordWebhookUrl } from '../Config/Config'
import { buildBugReportPayload, redactMessage } from '../Services/BugReport/BugReportPayload'
import { redactPath } from '../Utils/redaction'

const WEBHOOK = 'https://discord.com/api/webhooks/123/secret-token'
const config = vi.hoisted(() => ({ webhookUrl: '' }))

vi.mock('@api/clients', () => ({ redis: {} }))
vi.mock('rate-limiter-flexible', async original => {
	const actual = await original<typeof import('rate-limiter-flexible')>()
	return { ...actual, RateLimiterRedis: actual.RateLimiterMemory }
})
vi.mock('@api/Config/Config', async original => {
	const actual = await original<typeof import('../Config/Config')>()
	return { ...actual, default: { ...actual.default, bugReport: config } }
})

describe('bug report payload', () => {
	it('drops share ids, the query and the fragment from the path', () => {
		expect(redactPath('/s/Ab3-xY_9?ref=mail#top')).toBe('/s/[id]')
		expect(redactPath('/docs/cs/faq?x=1')).toBe('/docs/cs/faq')
		expect(redactPath('?x=1')).toBe('/')
	})

	it('removes identifiers the visitor typed, but keeps course codes, ids and times', () => {
		expect(redactMessage('see https://kreditozrouti.cz/s/Ab3-xY_9 and /ical/Zz12')).toBe('see https://kreditozrouti.cz/s/[id] and /ical/[id]')
		expect(redactMessage('write me: jan.novak@vse.cz, +420 777 123 456, 10.0.0.1')).toBe('write me: [e-mail], [phone], [ip]')
		expect(redactMessage('4IT101 (226055) v 9:15-10:45 má 6 kreditů')).toBe('4IT101 (226055) v 9:15-10:45 má 6 kreditů')
	})

	it.each([
		['2001:db8::8a2e:370:7334 nejde', '[ip] nejde'],
		['IP: fe80::1.', 'IP: [ip].'],
		['adresa [2001:0db8:0:0:0:0:0:1]:443', 'adresa [[ip]]:443'],
		['::ffff:10.0.0.1', '[ip]'],
		['jiří@vse.cz', '[e-mail]'],
		['jan.novák@seznam.cz', '[e-mail]'],
		['mail:jan@škola.cz', 'mail:[e-mail]'],
		['603.123.456', '[phone]'],
		['volej (+420) 603/123/456.', 'volej [phone].'],
		['00420 603 123 456', '[phone]'],
		['603 - 123 - 456', '[phone]'],
		['(603) 123 456', '[phone]'],
		['kreditozrouti.cz/S/Ab3-xY_9', 'kreditozrouti.cz/S/[id]'],
		['odkaz s/Ab3-xY_9', 'odkaz s/[id]'],
		['Share/Ab3-xY_9', 'Share/[id]']
	])('removes them however they are written: %s', (typed, sent) => {
		expect(redactMessage(typed)).toBe(sent)
	})

	it.each([
		'4IT101 od 10.09.2026 do 11.09.2026, 9:15-10:45',
		'kurz 226055/226056 v 10:45:00',
		'filtr s/bez kolize a std::vector',
		'verze 1.2.3, NB 177, 12:45::'
	])('keeps ordinary text: %s', text => {
		expect(redactMessage(text)).toBe(text)
	})

	it('cannot ping anyone or hide a link behind text', () => {
		const payload = buildBugReportPayload({ message: '@everyone [click](https://evil.example)', path: '/', version: '1' })

		expect(payload.allowed_mentions).toEqual({ parse: [] })
		expect(payload.embeds[0].description).not.toContain('@everyone')
		expect(payload.embeds[0].description).not.toContain('](')
	})

	it('caps the text and carries nothing but text, page and version', () => {
		const input = { message: 'a'.repeat(5000), path: '/courses', version: '1', ip: '10.0.0.1' }
		const payload = buildBugReportPayload(input)

		expect(payload.embeds[0].description).toHaveLength(1000)
		expect(payload.embeds[0].fields.map(field => field.name)).toEqual(['Page', 'Version'])
		expect(JSON.stringify(payload)).not.toContain('10.0.0.1')
	})
})

describe('webhook configuration', () => {
	it('accepts only https Discord webhooks', () => {
		vi.spyOn(console, 'warn').mockImplementation(() => undefined)

		expect(resolveDiscordWebhookUrl(WEBHOOK)).toBe(WEBHOOK)
		for (const value of [undefined, '', WEBHOOK.replace('https', 'http'), 'https://discord.com.evil.example/api/webhooks/1/a', 'https://example.com/'])
			expect(resolveDiscordWebhookUrl(value)).toBe('')
	})
})

describe('POST /bug-report', () => {
	const realFetch = globalThis.fetch
	const discord = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()

	async function startApp() {
		vi.resetModules()
		const { default: routes } = await import('../Routes/BugReportRoutes')
		const { default: errorHandler } = await import('../Handlers/ErrorHandler')
		const server = express().use('/bug-report', routes).use(errorHandler).listen(0)
		await once(server, 'listening')
		const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/bug-report`

		return {
			close: () => server.close(),
			send: async (body: unknown) => {
				const response = await realFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
				return { status: response.status, body: (await response.json()) as { ok?: boolean; code?: string } }
			}
		}
	}

	let app: Awaited<ReturnType<typeof startApp>>

	beforeEach(async () => {
		config.webhookUrl = WEBHOOK
		discord.mockReset().mockResolvedValue(new Response(null, { status: 204 }))
		vi.stubGlobal('fetch', discord)
		app = await startApp()
	})

	afterEach(() => {
		app.close()
		vi.unstubAllGlobals()
	})

	it('posts the redacted report to the webhook', async () => {
		expect(await app.send({ message: ' Filtr nefunguje ', path: '/s/secret?x=1' })).toEqual({ status: 202, body: { ok: true } })

		expect(discord).toHaveBeenCalledOnce()
		const [url, init] = discord.mock.calls[0]
		expect(url).toBe(WEBHOOK)
		expect(init.body).toContain('Filtr nefunguje')
		expect(init.body).not.toContain('secret')
	})

	it('answers with a code when the text is missing or too long', async () => {
		expect(await app.send({ message: '   ', path: '/' })).toEqual({ status: 422, body: { ok: false, code: 'invalid' } })
		expect(await app.send({ message: 'a'.repeat(1001), path: '/' })).toMatchObject({ body: { code: 'invalid' } })
		expect(discord).not.toHaveBeenCalled()
	})

	it('answers with a code when Discord refuses or does not respond', async () => {
		discord.mockResolvedValueOnce(new Response(null, { status: 500 }))
		expect(await app.send({ message: 'a', path: '/' })).toEqual({ status: 424, body: { ok: false, code: 'delivery-failed' } })

		discord.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'))
		expect(await app.send({ message: 'a', path: '/' })).toMatchObject({ body: { code: 'delivery-failed' } })
	})

	it('is off without a webhook', async () => {
		config.webhookUrl = ''
		expect(await app.send({ message: 'a', path: '/' })).toEqual({ status: 404, body: { ok: false, code: 'disabled' } })
	})

	it('limits one visitor with its own code', async () => {
		for (let i = 0; i < 5; i++) await app.send({ message: 'a', path: '/' })

		expect(await app.send({ message: 'a', path: '/' })).toMatchObject({ status: 429, body: { code: 'rate-limited' } })
		expect(discord).toHaveBeenCalledTimes(5)
	})
})

describe('daily budget', () => {
	it('stops posting for everyone once it is used up', async () => {
		config.webhookUrl = WEBHOOK
		vi.resetModules()
		const { default: service } = await import('../Services/BugReport/BugReportService')
		vi.stubGlobal('fetch', () => Promise.resolve(new Response(null, { status: 204 })))

		for (let i = 0; i < 100; i++) expect(await service.submit({ message: 'a', path: '/' })).toEqual({ ok: true })
		expect(await service.submit({ message: 'a', path: '/' })).toEqual({ ok: false, code: 'daily-budget' })
		vi.unstubAllGlobals()
	})
})
