import { generateApiKey } from '@kreditozrouti/core/partner-api'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** The keys in the database, and how often it was asked. */
const database = vi.hoisted(() => ({ keys: new Map<string, string>(), reads: 0 }))
vi.mock('@api/clients', () => {
	let prefix = ''
	const query = {
		innerJoin: () => query,
		select: () => query,
		where: (_column: string, _operator: string, value: string) => ((prefix = value), query),
		executeTakeFirst: () => {
			database.reads++
			const key_hash = database.keys.get(prefix)
			return Promise.resolve(key_hash && { key_id: 1, key_hash, prefix, scopes: [], allowed_origins: null, revoked_at: null, expires_at: null })
		}
	}
	return { mysql: { selectFrom: () => query }, redis: { set: () => Promise.resolve(null) } }
})

const { PartnerAuthService } = await import('../Services/Partner/PartnerAuthService')

const ask = (key: string, visitor: string) => PartnerAuthService.authenticate(`Bearer ${key}`, visitor)

function customer(): string {
	const { key, prefix, hash } = generateApiKey()
	database.keys.set(prefix, hash)
	return key
}

beforeEach(() => {
	vi.useFakeTimers()
	database.reads = 0
})
afterEach(() => vi.useRealTimers())

it('stops reading the database for a visitor who sends one unknown key after another', async () => {
	const answers = []
	for (let i = 0; i < 100; i++) answers.push(await ask(generateApiKey().key, 'a'))
	expect(database.reads).toBe(30)
	expect(answers[29]).toEqual({ ok: false, reason: 'unknown_key' })
	expect(answers[30]).toEqual({ ok: false, reason: 'too_many_unknown_keys', retryAfterSeconds: 60 })

	expect(await ask(customer(), 'b')).toMatchObject({ ok: true })
	await vi.advanceTimersByTimeAsync(61_000)
	expect(await ask(customer(), 'a')).toMatchObject({ ok: true })
})

it('lets a customer through whose address sends unknown keys too', async () => {
	const key = customer()
	await ask(key, 'c')
	for (let i = 0; i < 40; i++) await ask(generateApiKey().key, 'c')
	expect(await ask(key, 'c')).toMatchObject({ ok: true })
})

it('counts one wrong key once, however often it is sent at the same time', async () => {
	const wrong = generateApiKey().key
	const answers = await Promise.all(Array.from({ length: 40 }, () => ask(wrong, 'e')))
	expect(answers.every(answer => !answer.ok && answer.reason === 'unknown_key')).toBe(true)
	expect(database.reads).toBe(1)
	expect(await ask(customer(), 'e')).toMatchObject({ ok: true })
})

it('does not count keys that exist', async () => {
	for (let i = 0; i < 40; i++) expect(await ask(customer(), 'h')).toMatchObject({ ok: true })
})

it('reads no more keys when they arrive together', async () => {
	await Promise.all(Array.from({ length: 500 }, () => ask(generateApiKey().key, 'f')))
	expect(database.reads).toBe(30)
})

it('lets a customer through who comes back later to an address that sends unknown keys', async () => {
	const key = customer()
	await ask(key, 'g')
	await vi.advanceTimersByTimeAsync(20_000)
	for (let i = 0; i < 40; i++) await ask(generateApiKey().key, 'g')
	expect(await ask(key, 'g')).toMatchObject({ ok: true })
})

it('never limits a customer, and remembers its key while others fill the memory', async () => {
	const key = customer()
	for (let i = 0; i < 990; i++) await ask(generateApiKey().key, `visitor ${i}`)
	await ask(key, 'd')
	for (let i = 0; i < 900; i++) await ask(generateApiKey().key, `other ${i}`)
	database.reads = 0
	for (let i = 0; i < 100; i++) expect(await ask(key, 'd')).toMatchObject({ ok: true })
	expect(database.reads).toBe(0)
})
