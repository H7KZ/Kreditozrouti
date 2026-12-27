import { createHash } from 'crypto'
import { NextFunction, Request, Response } from 'express'
import config from '@api/Config/Config'
import { readAnswer, storeAnswer } from '@api/Services/answerCache'

function buildCacheKey(req: Request, prefix: string): string {
	// replacer sorts keys at every nesting level so nested filter props (day, time_from, etc.) are included
	const replacer = (_key: string, value: unknown) =>
		value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort()) : value
	const body = JSON.stringify(req.body ?? {}, replacer)
	// The full path: `req.path` alone is relative to the router.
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

		const cached = await readAnswer(key)
		if (cached !== null) {
			res.type('json').send(cached)
			return
		}

		const originalJson = res.json.bind(res)
		res.json = (body: unknown) => {
			if (res.statusCode < 200 || res.statusCode >= 300) return originalJson(body)
			const json = JSON.stringify(body)
			void storeAnswer(key, json, ttl)
			return res.type('json').send(json)
		}

		next()
	}
}
