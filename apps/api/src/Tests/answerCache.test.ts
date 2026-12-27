import { beforeEach, describe, expect, it, vi } from 'vitest'

const MB = 1024 * 1024
const stored = new Map<string, Buffer>()
const memory = { used: 40 * MB, max: 256 * MB }
const info = vi.fn(() => Promise.resolve(`# Memory\r\nused_memory:${memory.used}\r\nused_memory_human:x\r\nmaxmemory:${memory.max}\r\n`))

const state = new Map<string, string>()
const set = vi.fn((key: string, value: Buffer | string, ...options: unknown[]) => {
	if (typeof value !== 'string') return Promise.resolve(void stored.set(key, value))
	const previous = state.get(key) ?? null
	if (previous === null || !options.includes('NX')) state.set(key, value)
	return Promise.resolve(previous)
})

vi.mock('@api/clients', () => {
	const redis = {
		getBuffer: (key: string) => Promise.resolve(stored.get(key) ?? null),
		set,
		/** The one script of the cache: store when the state is still the one the answer was computed from. */
		eval: (_script: string, _keys: number, key: string, stateKey: string, value: Buffer, _ttl: number, current: string) =>
			state.get(stateKey) === current ? set(key, value) : Promise.resolve(null),
		del: (...keys: string[]) => Promise.resolve(keys.forEach(key => stored.delete(key) || state.delete(key))),
		scan: (_cursor: string, _match: string, pattern: string) =>
			Promise.resolve(['0', [...stored.keys()].filter(key => key.startsWith(pattern.slice(0, -1)))]),
		info
	}
	return { redis, queueRedis: redis }
})

const { dropCatalogAnswers, lookUpAnswer } = await import('../Services/answerCache')

const readAnswer = async (key: string) => (await lookUpAnswer(key)).json
const storeAnswer = async (key: string, json: string, ttl: number) => (await lookUpAnswer(key)).store(json, ttl)

/** The memory reading is reused for a moment, so every test starts later than the one before. */
let now = 1_000_000
beforeEach(() => {
	stored.clear()
	state.clear()
	info.mockClear()
	memory.used = 40 * MB
	memory.max = 256 * MB
	now += 60_000
	vi.setSystemTime(now)
})

const courses = JSON.stringify(
	Array.from({ length: 50 }, (_, id) => ({ id, title: 'Ekonomie životního prostředí', syllabus: 'Cílem předmětu je seznámit. '.repeat(100) }))
)

describe('cached answers', () => {
	it('come back as they were stored, in a fraction of the size', async () => {
		await storeAnswer('cache:a', courses, 300)

		expect(await readAnswer('cache:a')).toBe(courses)
		expect(stored.get('cache:a')!.length).toBeLessThan(courses.length / 4)
	})

	it('are not stored once Redis is half full, so shares, limits and queues always have room', async () => {
		memory.used = 129 * MB
		await storeAnswer('cache:a', courses, 300)

		expect(stored.size).toBe(0)
		expect(await readAnswer('cache:a')).toBeNull()
	})

	it('are stored again when there is room again', async () => {
		memory.used = 200 * MB
		await storeAnswer('cache:a', courses, 300)
		memory.used = 100 * MB
		vi.setSystemTime(now + 5_000)
		await storeAnswer('cache:a', courses, 300)

		expect(stored.size).toBe(1)
	})

	it('are stored without a limit where Redis has none', async () => {
		memory.used = 4000 * MB
		memory.max = 0
		await storeAnswer('cache:a', courses, 300)

		expect(stored.size).toBe(1)
	})

	it('are not stored when one of them would take the place of many', async () => {
		const random = Array.from({ length: 200_000 }, (_, i) => Math.sin(i).toString(36)).join()
		await storeAnswer('cache:a', JSON.stringify(random), 300)

		expect(stored.size).toBe(0)
	})

	it('ask Redis for its memory once in a while, not for every answer', async () => {
		await Promise.all(Array.from({ length: 20 }, (_, i) => storeAnswer(`cache:${i}`, courses, 300)))

		expect(info).toHaveBeenCalledTimes(1)
	})

	it('count as missing when the entry was written in another format', async () => {
		stored.set('cache:a', Buffer.from('{"data":[]}'))

		expect(await readAnswer('cache:a')).toBeNull()
	})

	it('never fail a request when Redis does', async () => {
		info.mockRejectedValueOnce(new Error('connection lost'))

		await expect(storeAnswer('cache:a', courses, 300)).resolves.toBeUndefined()
		expect(stored.size).toBe(0)

		vi.setSystemTime(now + 5_000)
		const place = await lookUpAnswer('cache:a')
		set.mockRejectedValueOnce(new Error('OOM command not allowed'))
		await expect(place.store(courses, 300)).resolves.toBeUndefined()
		expect(stored.size).toBe(0)
	})

	it.each(['cache:a', 'course:facets:a', 'studyplan:facets:a'])('are not stored under %s when the catalog changed while they were computed', async key => {
		const place = await lookUpAnswer(key)
		await dropCatalogAnswers()
		await place.store(courses, 300)
		expect(await readAnswer(key)).toBeNull()

		await storeAnswer(key, courses, 300)
		expect(await readAnswer(key)).toBe(courses)
	})

	it('of Studolog stay when the catalog changes, also one being fetched', async () => {
		await storeAnswer('studolog:a', '1', 300)
		const place = await lookUpAnswer('studolog:b')
		await dropCatalogAnswers()
		await place.store('2', 300)

		expect([await readAnswer('studolog:a'), await readAnswer('studolog:b')]).toEqual(['1', '2'])
	})

	it('are not stored when the state of the catalog is unknown', async () => {
		set.mockRejectedValueOnce(new Error('connection lost'))
		await storeAnswer('cache:a', courses, 300)

		expect(stored.size).toBe(0)
	})
})
