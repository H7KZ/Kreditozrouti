import { beforeEach, describe, expect, it, vi } from 'vitest'

const MB = 1024 * 1024
const stored = new Map<string, Buffer>()
const memory = { used: 40 * MB, max: 256 * MB }
const info = vi.fn(() => Promise.resolve(`# Memory\r\nused_memory:${memory.used}\r\nused_memory_human:x\r\nmaxmemory:${memory.max}\r\n`))

vi.mock('@api/clients', () => ({
	redis: {
		getBuffer: (key: string) => Promise.resolve(stored.get(key) ?? null),
		set: (key: string, value: Buffer) => Promise.resolve(stored.set(key, value)),
		info
	}
}))

const { readAnswer, storeAnswer } = await import('../Services/answerCache')

/** The memory reading is reused for a moment, so every test starts later than the one before. */
let now = 1_000_000
beforeEach(() => {
	stored.clear()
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
	})
})
