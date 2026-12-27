import { createHmac, timingSafeEqual } from 'crypto'

/**
 * Values the server hands out and gets back later. They carry their own content and signature, so nothing has to be
 * remembered and a restart does not end a sign-in. Each purpose signs with its own key: a client id can never pass as
 * a refresh token, nor either of them as an access token.
 */
export type Purpose = 'client' | 'refresh'

function signature(content: string, purpose: Purpose, secret: string): Buffer {
	const key = createHmac('sha256', secret).update(`mcp-${purpose}`).digest()
	return createHmac('sha256', key).update(content).digest()
}

export function seal(value: object, purpose: Purpose, secret: string): string {
	const content = Buffer.from(JSON.stringify(value)).toString('base64url')
	return `${content}.${signature(content, purpose, secret).toString('base64url')}`
}

/** The sealed value, or null when this server did not make it for this purpose. */
export function unseal(sealed: string, purpose: Purpose, secret: string): Record<string, unknown> | null {
	const [content, given, ...rest] = sealed.split('.')
	if (!content || !given || rest.length > 0) return null
	const expected = signature(content, purpose, secret)
	const actual = Buffer.from(given, 'base64url')
	if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
	return JSON.parse(Buffer.from(content, 'base64url').toString()) as Record<string, unknown>
}
