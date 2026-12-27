import { createHash } from 'crypto'
import { NextFunction, Request, Response } from 'express'
import config from '@api/Config/Config'
import { lookUpAnswer } from '@api/Services/answerCache'

function buildCacheKey(req: Request, prefix: string): string {
	// replacer sorts keys at every nesting level so nested filter props (day, time_from, etc.) are included
	const replacer = (_key: string, value: unknown) =>
		value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort()) : value
	const body = JSON.stringify(req.body ?? {}, replacer)
	// `req.path` is relative to the router, so on its own it is the same for every search route.
	const hash = createHash('sha256').update(`${req.method}:${req.baseUrl}${req.path}:${body}`).digest('hex')
	return `${prefix}:${hash}`
}

/** Caches successful JSON answers for `ttl` seconds. Everything under the default prefix is dropped when a course changes. */
export function withCache(ttl: number, prefix = 'cache') {
	return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
		if (config.cacheDisabled) {
			next()
			return
		}

		const key = buildCacheKey(req, prefix)

		let cached = await lookUpAnswer(key)
		const sendCached = (): boolean => {
			if (cached.json !== null) res.type('json').send(cached.json)
			return cached.json !== null
		}
		if (sendCached()) return
		res.locals.lookAgain = async () => {
			cached = await lookUpAnswer(key)
			return sendCached()
		}

		const originalJson = res.json.bind(res)
		res.json = (body: unknown) => {
			if (res.statusCode < 200 || res.statusCode >= 300) return originalJson(body)
			const json = JSON.stringify(body)
			res.locals.stored = cached.store(json, ttl)
			return res.type('json').send(json)
		}

		next()
	}
}
