import type { ApiScope, PartnerPrincipal } from '@kreditozrouti/types'
import type { RateLimiterRes } from 'rate-limiter-flexible'
import { apiKeyMatchesHash, extractBearerToken, parseApiKey } from '@kreditozrouti/core/partner-api'
import { ApiScopeValues } from '@kreditozrouti/types'
import { RateLimiterMemory } from 'rate-limiter-flexible'
import { mysql, redis } from '@api/clients'
import { ApiConsumerTable, ApiKeyTable, ApiPlanTable } from '@api/Database/types'

export type PartnerAuthFailure = 'missing' | 'malformed' | 'unknown_key' | 'revoked' | 'expired' | 'consumer_disabled'

export type PartnerAuthResult =
	| { ok: true; principal: PartnerPrincipal }
	| { ok: false; reason: PartnerAuthFailure }
	| { ok: false; reason: 'too_many_unknown_keys'; retryAfterSeconds: number }

interface KeyRecord {
	keyId: number
	keyHash: string
	prefix: string
	scopes: ApiScope[]
	allowedOrigins: string[]
	revokedAt: Date | null
	expiresAt: Date | null
	consumerId: number
	consumerSlug: string
	consumerDisabledAt: Date | null
	plan: PartnerPrincipal['plan']
}

/**
 * A revoked key keeps working for at most this long on a replica that cached it. Short enough for revocation
 * to feel immediate, long enough that a busy partner does not hit MySQL on every request.
 */
const CACHE_TTL_MS = 15_000
const CACHE_MAX_ENTRIES = 1000
const LAST_USED_INTERVAL_SECONDS = 60

/**
 * Different unknown keys one visitor may send in a minute, on each replica. Every one costs a database read, and nobody who has a
 * key sends that many. In memory, so it costs a good request nothing and works without Redis.
 */
const unknownKeys = new RateLimiterMemory({ points: 30, duration: 60 })

/** Keys that were found once. They are never refused by the limit above, also when somebody else at the same address guesses. */
const knownPrefixes = new Set<string>()

/** Reads that are running, so that requests with one key that arrive together read it once and count once. */
const reading = new Map<string, ReturnType<typeof readKey>>()

const cache = new Map<string, { record: KeyRecord | null; expiresAt: number }>()

function cachedKey(prefix: string): KeyRecord | null | undefined {
	const cached = cache.get(prefix)
	return cached && cached.expiresAt > Date.now() ? cached.record : undefined
}

async function loadKey(prefix: string): Promise<KeyRecord | null> {
	const row = await mysql
		.selectFrom(`${ApiKeyTable._table} as k`)
		.innerJoin(`${ApiConsumerTable._table} as c`, 'c.id', 'k.consumer_id')
		.innerJoin(`${ApiPlanTable._table} as p`, 'p.id', 'c.plan_id')
		.select([
			'k.id as key_id',
			'k.key_hash',
			'k.prefix',
			'k.scopes',
			'k.allowed_origins',
			'k.revoked_at',
			'k.expires_at',
			'c.id as consumer_id',
			'c.slug as consumer_slug',
			'c.disabled_at as consumer_disabled_at',
			'p.name as plan_name',
			'p.requests_per_minute',
			'p.requests_per_day'
		])
		.where('k.prefix', '=', prefix)
		.executeTakeFirst()

	const record: KeyRecord | null = row
		? {
				keyId: row.key_id,
				keyHash: row.key_hash,
				prefix: row.prefix,
				scopes: row.scopes.filter((s): s is ApiScope => (ApiScopeValues as readonly string[]).includes(s)),
				allowedOrigins: row.allowed_origins ?? [],
				revokedAt: row.revoked_at,
				expiresAt: row.expires_at,
				consumerId: row.consumer_id,
				consumerSlug: row.consumer_slug,
				consumerDisabledAt: row.consumer_disabled_at,
				plan: { name: row.plan_name, requestsPerMinute: row.requests_per_minute, requestsPerDay: row.requests_per_day }
			}
		: null

	// A map keeps the order of insertion, so the first entry is the oldest one.
	cache.delete(prefix)
	if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value!)
	cache.set(prefix, { record, expiresAt: Date.now() + CACHE_TTL_MS })

	return record
}

/**
 * The key from the database, or how long this visitor has to wait. Counted before the read and given back for a key that
 * exists: requests that arrive together would otherwise all read before the first one is counted.
 */
async function readKey(prefix: string, visitor: string): Promise<KeyRecord | null | { waitMs: number }> {
	const isCounted = !knownPrefixes.has(prefix)
	if (isCounted) {
		try {
			await unknownKeys.consume(visitor)
		} catch (spent) {
			return { waitMs: (spent as RateLimiterRes).msBeforeNext }
		}
	}
	const record = await loadKey(prefix)
	if (record) knownPrefixes.add(prefix)
	else knownPrefixes.delete(prefix)
	if (record && isCounted) await unknownKeys.reward(visitor)
	return record
}

function readKeyOnce(prefix: string, visitor: string): ReturnType<typeof readKey> {
	const id = `${prefix} ${visitor}`
	const read = reading.get(id) ?? readKey(prefix, visitor).finally(() => reading.delete(id))
	reading.set(id, read)
	return read
}

/** Records `last_used_at` at most once per minute per key, so a busy key costs one write a minute. */
function touchLastUsed(keyId: number): void {
	redis
		.set(`apikey:last_used:${keyId}`, '1', 'EX', LAST_USED_INTERVAL_SECONDS, 'NX')
		.then(async acquired => {
			if (acquired !== 'OK') return
			await mysql
				.updateTable(ApiKeyTable._table)
				.set({ last_used_at: new Date().toISOString().slice(0, 19).replace('T', ' ') })
				.where('id', '=', keyId)
				.execute()
		})
		.catch(() => {
			/* last_used_at is informational, never fail a request over it */
		})
}

export const PartnerAuthService = {
	/**
	 * Resolves an `Authorization` header to a principal. The reason is for logs only and must not be sent to the caller.
	 *
	 * @param visitor who sent the request, as the limits count them.
	 */
	async authenticate(authorizationHeader: string | undefined, visitor: string): Promise<PartnerAuthResult> {
		const token = extractBearerToken(authorizationHeader)
		if (!token) return { ok: false, reason: 'missing' }

		const parsed = parseApiKey(token)
		if (!parsed) return { ok: false, reason: 'malformed' }

		let record = cachedKey(parsed.prefix)
		if (record === undefined) {
			const read = await readKeyOnce(parsed.prefix, visitor)
			if (read && 'waitMs' in read) return { ok: false, reason: 'too_many_unknown_keys', retryAfterSeconds: Math.ceil(read.waitMs / 1000) }
			record = read
		}
		if (!record || !apiKeyMatchesHash(parsed.key, record.keyHash)) return { ok: false, reason: 'unknown_key' }

		const now = Date.now()
		if (record.revokedAt) return { ok: false, reason: 'revoked' }
		if (record.expiresAt && record.expiresAt.getTime() <= now) return { ok: false, reason: 'expired' }
		if (record.consumerDisabledAt) return { ok: false, reason: 'consumer_disabled' }

		touchLastUsed(record.keyId)

		return {
			ok: true,
			principal: {
				consumerId: record.consumerId,
				consumerSlug: record.consumerSlug,
				keyId: record.keyId,
				keyPrefix: record.prefix,
				scopes: record.scopes,
				allowedOrigins: record.allowedOrigins,
				plan: record.plan
			}
		}
	}
}

export function hasScope(principal: PartnerPrincipal, scope: ApiScope): boolean {
	return principal.scopes.includes(scope)
}
