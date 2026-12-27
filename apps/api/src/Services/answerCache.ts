import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { zstdCompress, zstdDecompress } from 'node:zlib'
import { queueRedis, redis } from '@api/clients'

const compress = promisify(zstdCompress)
const decompress = promisify(zstdDecompress)

/**
 * Cached answers share one Redis with shared timetables, calendars, request limits and the scraping queues. That Redis never
 * evicts, so when it is full those stop working. Answers can always be computed again: they may only use what is below this share.
 */
const MEMORY_SHARE = 0.5
const MEMORY_CHECK_INTERVAL_MS = 1000
/** Compressed. A list of 50 courses takes about 90 KB. */
const MAX_ANSWER_BYTES = 256 * 1024

/** Prefixes of the answers computed from courses and study plans. Others, such as Studolog's, survive a change of a course. */
const CATALOG_PREFIXES = ['cache:', 'course:facets:', 'studyplan:facets:']

/**
 * Names the state of the catalog that new answers are computed from. Dropping the answers deletes it, so one that was being
 * computed meanwhile, perhaps from the old rows, finds another name and is not stored. A deletion, because it also works in
 * a full Redis.
 */
const CATALOG_STATE_KEY = 'answers:catalog-state'
/** When the last finished drop began, in milliseconds. Answers from before it are gone. */
const CATALOG_DROPPED_AT_KEY = 'answers:catalog-dropped-at'
const STORE_IF_STATE_IS_CURRENT = "if redis.call('get', KEYS[2]) == ARGV[3] then redis.call('set', KEYS[1], ARGV[1], 'EX', ARGV[2]) end"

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

/** One place in the cache, looked up before the answer is computed. */
export interface CachedAnswer {
	/** The stored JSON text, or null when there is none or it cannot be read. */
	json: string | null
	/** Keeps the computed JSON text for `ttl` seconds, unless there is no room or the catalog has changed since the lookup. Never throws. */
	store: (json: string, ttl: number) => Promise<void>
}

/** Call this before reading the data the answer is computed from. Never throws. */
export async function lookUpAnswer(key: string): Promise<CachedAnswer> {
	const json = await read(key)
	if (json !== null) return { json, store: () => Promise.resolve() }

	const dependsOnCatalog = CATALOG_PREFIXES.some(prefix => key.startsWith(prefix))
	const state = dependsOnCatalog ? await catalogState() : null
	return {
		json: null,
		async store(json, ttl) {
			// The state is unknown when Redis did not answer.
			if (dependsOnCatalog && state === null) return
			try {
				if (!(await hasRoom())) return
				const stored = await compress(json)
				if (stored.length > MAX_ANSWER_BYTES) return
				if (state === null) await redis.set(key, stored, 'EX', ttl)
				else await redis.eval(STORE_IF_STATE_IS_CURRENT, 2, key, CATALOG_STATE_KEY, stored, ttl, state)
			} catch {
				// The next request computes the answer again.
			}
		}
	}
}

/** Drops every answer computed from courses and study plans, and keeps those being computed right now from being stored. */
export async function dropCatalogAnswers(): Promise<void> {
	const startedAt = Date.now()
	await queueRedis.del(CATALOG_STATE_KEY)
	for (const prefix of CATALOG_PREFIXES) {
		let cursor = '0'
		do {
			const [nextCursor, keys] = await queueRedis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 500)
			cursor = nextCursor
			if (keys.length > 0) await queueRedis.del(...keys)
		} while (cursor !== '0')
	}
	// Only saves a needless drop later, so a full Redis must not fail this one.
	await queueRedis.set(CATALOG_DROPPED_AT_KEY, startedAt).catch(() => undefined)
}

/** When the last finished drop began, on any replica; 0 when nobody knows. */
export async function catalogDroppedAt(): Promise<number> {
	return Number(await queueRedis.get(CATALOG_DROPPED_AT_KEY))
}

async function read(key: string): Promise<string | null> {
	try {
		const stored = await redis.getBuffer(key)
		return stored ? (await decompress(stored)).toString('utf8') : null
	} catch {
		return null
	}
}

async function catalogState(): Promise<string | null> {
	const fresh = randomUUID()
	try {
		return (await redis.set(CATALOG_STATE_KEY, fresh, 'NX', 'GET')) ?? fresh
	} catch {
		return null
	}
}
