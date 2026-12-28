import parser from 'body-parser'

/** Requests of the site nest about four levels. */
const MAX_DEPTH = 20

const [QUOTE, BACKSLASH] = [0x22, 0x5c]
const OPENING = new Set([0x5b, 0x7b])
const CLOSING = new Set([0x5d, 0x7d])

function isNestedTooDeep(body: Buffer): boolean {
	let depth = 0
	let isInText = false
	for (let i = 0; i < body.length; i++) {
		const byte = body[i]
		if (isInText) {
			if (byte === BACKSLASH) i++
			else if (byte === QUOTE) isInText = false
		} else if (byte === QUOTE) isInText = true
		else if (OPENING.has(byte) && ++depth > MAX_DEPTH) return true
		else if (CLOSING.has(byte)) depth--
	}
	return false
}

/**
 * Parses incoming request bodies as JSON.
 * Populates `req.body` with the parsed object.
 */
export const ParserJSONMiddleware = parser.json({
	limit: '256kb',
	verify: (_req, _res, body, encoding) => {
		// The bytes are read as UTF-8 below, and no client of the site sends anything else.
		if (encoding !== 'utf-8') throw new Error('The request body is not in UTF-8')
		if (isNestedTooDeep(body)) throw new Error('The request body is nested too deep')
	}
})
