import { createHash } from 'crypto'
import { seal, unseal } from '@mcp/OAuth/SignedValue'

/** Limits of a registration. The client id carries the addresses and travels in the address of the sign-in page. */
const MAX_REDIRECT_URIS = 10
const MAX_REDIRECT_URIS_LENGTH = 2000

export function areRedirectUrisTooLong(redirectUris: readonly string[]): boolean {
	return redirectUris.length > MAX_REDIRECT_URIS || redirectUris.join('').length > MAX_REDIRECT_URIS_LENGTH
}

/** The registration is the client id itself, so it works for as long as the signing secret stays the same. */
export function issueClientId(redirectUris: readonly string[], secret: string): string {
	return seal({ redirect_uris: redirectUris, iat: Math.floor(Date.now() / 1000) }, 'client', secret)
}

/** Redirect addresses the client registered, or null for an id this server did not issue. */
export function readClientId(clientId: string, secret: string): string[] | null {
	const redirectUris = unseal(clientId, 'client', secret)?.redirect_uris
	return Array.isArray(redirectUris) ? redirectUris.map(String) : null
}

/** Days without use after which the assistant has to go through the sign-in page again. */
const REFRESH_TTL_S = 30 * 24 * 3600

const fingerprint = (clientId: string) => createHash('sha256').update(clientId).digest('base64url')

/** Every use gives a new token with a new end, so a connection in use does not run out. */
export function issueRefreshToken(clientId: string, signInId: string, secret: string): string {
	return seal({ client: fingerprint(clientId), sid: signInId, exp: Math.floor(Date.now() / 1000) + REFRESH_TTL_S }, 'refresh', secret)
}

/** The sign-in a refresh token belongs to, or null when it has ended or was issued to another client. */
export function readRefreshToken(token: string, clientId: string, secret: string): string | null {
	const payload = unseal(token, 'refresh', secret)
	if (payload?.client !== fingerprint(clientId)) return null
	if (typeof payload.exp !== 'number' || Date.now() / 1000 > payload.exp) return null
	return String(payload.sid)
}
