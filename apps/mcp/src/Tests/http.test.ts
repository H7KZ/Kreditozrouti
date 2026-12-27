import { createHash } from 'node:crypto'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { issueClientId } from '@mcp/OAuth/OAuthClient'
import { signAccessToken } from '@mcp/OAuth/OAuthJWT'
import { seal, unseal } from '@mcp/OAuth/SignedValue'
import { textOf } from '@mcp/Tests/support/connect'
import { course, MemoryCatalogue, unit } from '@mcp/Tests/support/MemoryCatalogue'

const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const LOOPBACK = 'http://localhost:9999/callback'
const VERIFIER = 'v'.repeat(43)
/** `MCP_JWT_SECRET` and `MCP_BASE_URL` of vitest.config.ts. */
const SECRET = 'secret-of-the-tests'
const BASE_URL = 'http://localhost:3000'
const OPTIMIZE = { name: 'vse_optimize_timetable', arguments: { course_ids: [1] } }

const catalogue = new MemoryCatalogue([course(1, '4DM205', 'Úvod do demografie', { units: [unit(11, 'lecture', ['monday', '16:15', '17:45'])] })])
const servers: Server[] = []

/** A server started from nothing, as after a release: every module is loaded again, so nothing is left in memory. */
async function start(): Promise<string> {
	vi.resetModules()
	const { createApp } = await import('@mcp/app')
	const server = createApp(catalogue).listen(0)
	servers.push(server)
	await new Promise(resolve => server.once('listening', resolve))
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

afterEach(() => {
	vi.useRealTimers()
	for (const server of servers.splice(0)) {
		server.closeAllConnections()
		server.close()
	}
})

async function register(base: string, redirectUris = [REDIRECT]) {
	const response = await fetch(`${base}/mcp/oauth/register`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ redirect_uris: redirectUris, client_name: 'Claude' })
	})
	return { status: response.status, clientId: ((await response.json()) as { client_id: string }).client_id }
}

const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url')

function authorize(base: string, clientId: string, headers: Record<string, string> = {}, challenge = CHALLENGE, redirectUri = REDIRECT) {
	const query = new URLSearchParams({
		response_type: 'code',
		client_id: clientId,
		redirect_uri: redirectUri,
		code_challenge: challenge,
		code_challenge_method: 'S256',
		state: 'abc'
	})
	return fetch(`${base}/mcp/oauth/authorize?${query}`, { redirect: 'manual', headers })
}

async function token(base: string, fields: Record<string, string>) {
	const response = await fetch(`${base}/mcp/oauth/token`, { method: 'POST', body: new URLSearchParams(fields) })
	return { status: response.status, body: (await response.json()) as { access_token: string; refresh_token: string; error?: string } }
}

const refresh = (base: string, clientId: string, refreshToken: string) =>
	token(base, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId })

/** Goes through the sign-in page and trades the code for tokens, with fields of the second step replaced. */
async function redeem(base: string, clientId: string, fields: Record<string, string> = {}) {
	const location = new URL((await authorize(base, clientId)).headers.get('location')!)
	const code = location.searchParams.get('code')!
	return token(base, { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: VERIFIER, client_id: clientId, ...fields })
}

const signIn = async (base: string, clientId: string) => (await redeem(base, clientId)).body

async function client(base: string, accessToken: string): Promise<Client> {
	const connected = new Client({ name: 'test', version: '1' })
	const requestInit = { headers: { Authorization: `Bearer ${accessToken}` } }
	await connected.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit }))
	return connected
}

const post = (base: string, accessToken: string, body: unknown, headers: Record<string, string> = {}) =>
	fetch(`${base}/mcp`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
		body: JSON.stringify(body)
	})

describe('sign-in', () => {
	it('lets a client in and answers it', async () => {
		const base = await start()
		const { access_token } = await signIn(base, (await register(base)).clientId)
		const { tools } = await (await client(base, access_token)).listTools()
		expect(tools.map(tool => tool.name)).toContain('vse_get_study_plan')
	})

	it.each(['register', 'token'])('answers a request to %s without a body as a mistake of the client', async path => {
		expect((await fetch(`${await start()}/mcp/oauth/${path}`, { method: 'POST' })).status).toBe(400)
	})

	it('answers a list in place of the secret of a sign-in as a mistake of the client', async () => {
		const base = await start()
		const { clientId } = await register(base)
		const code = new URL((await authorize(base, clientId)).headers.get('location')!).searchParams.get('code')
		const response = await fetch(`${base}/mcp/oauth/token`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: [VERIFIER], client_id: clientId })
		})
		expect(response.status).toBe(400)
	})

	it('survives the end of the access token and a restart of the server', async () => {
		const before = await start()
		const { clientId } = await register(before)
		const tokens = await signIn(before, clientId)

		const after = await start()
		vi.useFakeTimers({ now: Date.now() + 2 * 3600_000, toFake: ['Date'] })
		expect((await post(after, tokens.access_token, {})).status).toBe(401)
		const renewed = await refresh(after, clientId, tokens.refresh_token)
		expect(renewed.status).toBe(200)
		await expect((await client(after, renewed.body.access_token)).listTools()).resolves.toBeDefined()
		expect((await authorize(after, clientId)).status).toBe(302)
	})

	it('ends a sign-in nobody used for a long time', async () => {
		const base = await start()
		const { clientId } = await register(base)
		const { refresh_token } = await signIn(base, clientId)
		vi.useFakeTimers({ now: Date.now() + 31 * 24 * 3600_000, toFake: ['Date'] })
		expect(await refresh(base, clientId, refresh_token)).toMatchObject({ status: 400, body: { error: 'invalid_grant' } })
	})

	it('takes no value for another one and no changed value', async () => {
		const base = await start()
		const { clientId } = await register(base)
		const other = (await register(base, [REDIRECT, LOOPBACK])).clientId
		const tokens = await signIn(base, clientId)

		expect((await post(base, tokens.refresh_token, {})).status).toBe(401)
		expect((await post(base, clientId, {})).status).toBe(401)
		expect((await refresh(base, clientId, tokens.access_token)).status).toBe(400)
		expect((await refresh(base, clientId, clientId)).status).toBe(400)
		expect((await refresh(base, other, tokens.refresh_token)).status).toBe(400)

		expect(unseal(seal({ sid: '1' }, 'client', 'secret'), 'refresh', 'secret')).toBeNull()
		const forged = Buffer.from(JSON.stringify({ redirect_uris: ['https://evil.example'] })).toString('base64url') + '.' + clientId.split('.')[1]
		expect((await authorize(base, forged)).status).toBe(400)
	})

	it('sends a code only to an address that is registered and still allowed', async () => {
		const base = await start()
		const { clientId } = await register(base)
		expect((await authorize(base, clientId, {}, CHALLENGE, LOOPBACK)).status).toBe(400)

		const noLongerAllowed = 'https://assistant.example/callback'
		expect((await authorize(base, issueClientId([noLongerAllowed], SECRET), {}, CHALLENGE, noLongerAllowed)).status).toBe(400)
	})

	it('gives tokens only to the one who started the sign-in, with the same address', async () => {
		const base = await start()
		const { clientId } = await register(base, [REDIRECT, LOOPBACK])
		const refused = { status: 400, body: { error: 'invalid_grant' } }
		expect(await redeem(base, clientId, { code_verifier: 'w'.repeat(43) })).toMatchObject(refused)
		expect(await redeem(base, clientId, { redirect_uri: LOOPBACK })).toMatchObject(refused)
		expect((await redeem(base, clientId)).status).toBe(200)
	})

	it('takes an access token only from this server and for this server', async () => {
		const base = await start()
		const status = async (issuer: string, audience: string) => (await post(base, signAccessToken('1', issuer, audience, SECRET), {})).status
		expect(await status(BASE_URL, `${BASE_URL}/mcp`)).not.toBe(401)
		expect(await status(BASE_URL, 'https://other.example/mcp')).toBe(401)
		expect(await status('https://other.example', `${BASE_URL}/mcp`)).toBe(401)
	})

	it('tells a client where to sign in, also when its token has ended', async () => {
		const base = await start()
		const challenge = async (headers: Record<string, string>) => (await fetch(`${base}/mcp`, { method: 'POST', headers })).headers.get('www-authenticate')
		const place = `resource_metadata="${BASE_URL}/.well-known/oauth-protected-resource"`
		expect(await challenge({})).toContain(place)
		expect(await challenge({ Authorization: 'Bearer ended' })).toContain(place)
		expect(await challenge({ Authorization: 'Bearer ended' })).toContain('error="invalid_token"')
	})

	it('keeps no challenge of another length than a real one', async () => {
		const base = await start()
		const { clientId } = await register(base)
		expect((await authorize(base, clientId, {}, 'x'.repeat(12_000))).status).toBe(400)
		expect((await authorize(base, clientId)).status).toBe(302)
	})

	it('refuses addresses that are not allowed or too long for a client id', async () => {
		const base = await start()
		expect((await register(base, ['https://evil.example/callback'])).status).toBe(400)
		expect((await register(base, [`https://claude.ai/${'a'.repeat(3000)}`])).status).toBe(400)
	})

	it('tells a person what to do when the connection is not known', async () => {
		const base = await start()
		const page = await authorize(base, 'a-client-of-the-old-server', { Accept: 'text/html', 'Accept-Language': 'cs-CZ' })
		expect(page.headers.get('content-type')).toContain('text/html')
		expect(await page.text()).toContain('Připojení vypršelo. Odeber Kreditožrouty')
		expect(await (await authorize(base, 'x', { Accept: 'text/html', 'Accept-Language': 'en' })).text()).toContain('add it again')
		expect(await (await authorize(base, 'x', { Accept: 'application/json' })).json()).toMatchObject({ error: 'invalid_client' })
	})
})

const checkConflicts = { name: 'vse_check_timetable_conflicts', arguments: { course_ids: [1] } }
const batchOf = (size: number, params: object = OPTIMIZE) => Array.from({ length: size }, (_, id) => ({ jsonrpc: '2.0', id, method: 'tools/call', params }))
const LIMITED = /limited to 20 a minute together\. Wait \d+ seconds and try again\./

describe('limits', () => {
	it('answers too many timetables and conflict checks in words, and only the one who asked for them', async () => {
		const base = await start()
		const { clientId } = await register(base)
		const busy = await client(base, (await signIn(base, clientId)).access_token)
		for (let i = 0; i < 10; i++) {
			expect((await busy.callTool(OPTIMIZE)).isError).toBeFalsy()
			expect((await busy.callTool(checkConflicts)).isError).toBeFalsy()
		}

		for (const call of [OPTIMIZE, checkConflicts]) {
			const refused = await busy.callTool(call)
			expect(refused.isError).toBe(true)
			expect(textOf(refused)).toMatch(LIMITED)
		}
		expect((await busy.callTool({ name: 'vse_search_courses', arguments: {} })).isError).toBeFalsy()

		const classmate = await client(base, (await signIn(base, clientId)).access_token)
		expect((await classmate.callTool(OPTIMIZE)).isError).toBeFalsy()
	})

	it('counts every call of a batch', async () => {
		const base = await start()
		const { access_token } = await signIn(base, (await register(base)).clientId)
		expect(await (await post(base, access_token, batchOf(12, checkConflicts))).text()).not.toMatch(LIMITED)
		const answers = (await (await post(base, access_token, batchOf(9, checkConflicts))).json()) as { id: number; result: { isError: boolean } }[]
		expect(answers).toHaveLength(9)
		expect(answers.every(answer => answer.result.isError)).toBe(true)
	})

	it('answers a huge batch shortly and counts refused requests', async () => {
		const base = await start()
		const { access_token } = await signIn(base, (await register(base)).clientId)
		const huge = () => post(base, access_token, Array(5000).fill({ id: 1 }))
		const first = await huge()
		expect(first.status).toBe(400)
		expect((await first.text()).length).toBeLessThan(200)
		for (let i = 1; i < 300; i++) await (await huge()).text()
		expect((await post(base, access_token, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status).toBe(429)
	})

	it('has one limit for all sign-ins and addresses of a network', async () => {
		const base = await start()
		const { clientId } = await register(base)
		const from = async (address: string) => {
			const { access_token } = await signIn(base, clientId)
			return (await post(base, access_token, batchOf(15), { 'X-Forwarded-For': address })).text()
		}
		expect(await from('2001:db8:1:100::1')).not.toMatch(LIMITED)
		expect(await from('2001:db8:1:1ff::2')).not.toMatch(LIMITED)
		expect(await from('2001:db8:1:142::3')).toMatch(LIMITED)
		expect(await from('2001:db8:1:200::1')).not.toMatch(LIMITED)
		expect(await from('192.0.2.1')).not.toMatch(LIMITED)
	})
})

describe('a visitor behind two proxies', () => {
	it('has a limit of their own, whatever address the nearer proxy has', async () => {
		vi.stubEnv('MCP_TRUSTED_PROXY_HOPS', '2')
		const base = await start()
		vi.unstubAllEnvs()
		const from = async (visitor: string) => (await authorize(base, 'unknown', { 'X-Forwarded-For': `198.51.100.1, ${visitor}, 172.64.0.1` })).status
		for (let i = 0; i < 30; i++) expect(await from('203.0.113.7')).not.toBe(429)
		expect(await from('203.0.113.7')).toBe(429)
		expect(await from('203.0.113.8')).not.toBe(429)
	})
})

describe('a request that is not JSON', () => {
	it('gets an answer of the protocol and is not written to the log', async () => {
		const log = [vi.spyOn(console, 'error'), vi.spyOn(process.stderr, 'write'), vi.spyOn(process.stdout, 'write')]
		const base = await start()
		const response = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"jmeno": "Jan' })
		expect(response.status).toBe(400)
		expect(await response.json()).toEqual({ jsonrpc: '2.0', id: null, error: { code: -32_700, message: 'The request is not valid JSON.' } })
		expect(JSON.stringify(log.map(spy => spy.mock.calls))).not.toContain('jmeno')
		vi.restoreAllMocks()
	})
})

describe('the address in a browser', () => {
	it('leads people to the guide and tells clients to use POST', async () => {
		const base = await start()
		const open = (headers: Record<string, string>) => fetch(`${base}/mcp`, { redirect: 'manual', headers })
		const page = await open({ Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'cs' })
		expect([page.status, page.headers.get('location')]).toEqual([302, 'https://kreditozrouti.cz/docs/cs/mcp'])
		const stream = await open({ Accept: 'text/event-stream' })
		expect([stream.status, stream.headers.get('allow')]).toEqual([405, 'POST'])
		expect((await fetch(`${base}/mcp/health`)).status).toBe(200)
	})
})
