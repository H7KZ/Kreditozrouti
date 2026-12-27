import { promisify } from 'node:util'
import { zstdCompress, zstdDecompress } from 'node:zlib'
import { redis } from '@api/clients'

const compress = promisify(zstdCompress)
const decompress = promisify(zstdDecompress)

/**
 * Cached answers live in the same Redis as the queues, which need one that does not evict. Answers can always be computed again,
 * so they only use what is below this share.
 */
const MEMORY_SHARE = 0.5
const MEMORY_CHECK_INTERVAL_MS = 1000
/** Compressed. A list of 50 courses takes about 90 KB. */
const MAX_ANSWER_BYTES = 256 * 1024

let roomCheckedAt = 0
let room: Promise<boolean> = Promise.resolve(false)

function hasRoom(): Promise<boolean> {
	if (Date.now() - roomCheckedAt >= MEMORY_CHECK_INTERVAL_MS) {
		roomCheckedAt = Date.now()
		room = redis.info('memory').then(isBelowShare, () => false)
	}
	return room
}

function isBelowShare(info: string): boolean {
	const used = Number(/^used_memory:(\d+)/m.exec(info)?.[1])
	const max = Number(/^maxmemory:(\d+)/m.exec(info)?.[1])
	return max === 0 || used < max * MEMORY_SHARE
}

/** The stored JSON text, or null when there is none or it cannot be read. */
export async function readAnswer(key: string): Promise<string | null> {
	try {
		const stored = await redis.getBuffer(key)
		return stored ? (await decompress(stored)).toString('utf8') : null
	} catch {
		return null
	}
}

/** Keeps a JSON text for `ttl` seconds if there is room for it. Never throws. */
export async function storeAnswer(key: string, json: string, ttl: number): Promise<void> {
	try {
		if (!(await hasRoom())) return
		const stored = await compress(json)
		if (stored.length <= MAX_ANSWER_BYTES) await redis.set(key, stored, 'EX', ttl)
	} catch {
		// The next request computes the answer again.
	}
}
