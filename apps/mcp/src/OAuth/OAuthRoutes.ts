import { randomUUID } from 'crypto'
import type { RedirectUriPolicy } from '@mcp/OAuth/RedirectUri'
import type { Request, Response, Router as RouterType } from 'express'
import { Router } from 'express'
import Config from '@mcp/Config/Config'
import { areRedirectUrisTooLong, issueClientId, issueRefreshToken, readClientId, readRefreshToken } from '@mcp/OAuth/OAuthClient'
import { ACCESS_TOKEN_TTL_S, signAccessToken, verifyPkce } from '@mcp/OAuth/OAuthJWT'
import { OAuthStore } from '@mcp/OAuth/OAuthStore'
import { isAllowedRedirectUri } from '@mcp/OAuth/RedirectUri'
import { sendSignInError } from '@mcp/OAuth/SignInErrorPage'

const router: RouterType = Router()

// Only https callbacks to allowlisted hosts or http loopback callbacks may
// receive an authorization code - stops the flow being used as an open-redirect primitive.
const redirectUriPolicy: RedirectUriPolicy = {
	allowedHosts: Config.allowedRedirectHosts,
	allowLocalhost: true
}

// RFC 9728 - protected resource metadata
router.get('/.well-known/oauth-protected-resource', (_req: Request, res: Response) => {
	res.json({
		resource: `${Config.baseUrl}/mcp`,
		authorization_servers: [Config.baseUrl]
	})
})

// RFC 8414 - authorization server metadata
router.get('/.well-known/oauth-authorization-server', (_req: Request, res: Response) => {
	const base = Config.baseUrl

	res.json({
		issuer: base,
		authorization_endpoint: `${base}/mcp/oauth/authorize`,
		token_endpoint: `${base}/mcp/oauth/token`,
		registration_endpoint: `${base}/mcp/oauth/register`,
		response_types_supported: ['code'],
		grant_types_supported: ['authorization_code', 'refresh_token'],
		code_challenge_methods_supported: ['S256'],
		token_endpoint_auth_methods_supported: ['none']
	})
})

// RFC 7591 - dynamic client registration (auto-approve: public data)
router.post('/mcp/oauth/register', (req: Request, res: Response) => {
	const body = (req.body ?? {}) as Record<string, unknown>
	const redirectUris = Array.isArray(body.redirect_uris) ? (body.redirect_uris as string[]) : []

	if (redirectUris.length === 0) {
		res.status(400).json({ error: 'invalid_client_metadata', error_description: 'redirect_uris required' })
		return
	}

	if (!redirectUris.every(uri => typeof uri === 'string' && isAllowedRedirectUri(uri, redirectUriPolicy))) {
		res.status(400).json({
			error: 'invalid_redirect_uri',
			error_description: 'One or more redirect_uris are not permitted'
		})
		return
	}

	if (areRedirectUrisTooLong(redirectUris)) {
		res.status(400).json({ error: 'invalid_client_metadata', error_description: 'Too many or too long redirect_uris' })
		return
	}

	res.status(201).json({
		client_id: issueClientId(redirectUris, Config.jwtSecret),
		client_id_issued_at: Math.floor(Date.now() / 1000),
		client_name: typeof body.client_name === 'string' ? body.client_name : undefined,
		redirect_uris: redirectUris,
		grant_types: ['authorization_code', 'refresh_token'],
		response_types: ['code'],
		token_endpoint_auth_method: 'none'
	})
})

// OAuth 2.1 authorization endpoint - auto-approves (public server, no user login needed)
router.get('/mcp/oauth/authorize', (req: Request, res: Response) => {
	const { client_id, redirect_uri, code_challenge, code_challenge_method, response_type, state } = req.query as Record<string, string>

	if (response_type !== 'code') {
		sendSignInError(req, res, 'incomplete', { error: 'unsupported_response_type', error_description: 'Only response_type=code is supported' })
		return
	}

	// A repeated parameter arrives as an array. An S256 challenge has always 43 characters; it is kept in memory for a minute.
	const isComplete = [client_id, redirect_uri, code_challenge].every(value => typeof value === 'string' && value !== '')
	if (!isComplete || !client_id || !redirect_uri || !/^[\w-]{43}$/.test(code_challenge ?? '') || !code_challenge || code_challenge_method !== 'S256') {
		sendSignInError(req, res, 'incomplete', {
			error: 'invalid_request',
			error_description: 'Missing required parameters or unsupported code_challenge_method'
		})
		return
	}

	const registeredUris = readClientId(client_id, Config.jwtSecret)
	if (!registeredUris) {
		sendSignInError(req, res, 'expired', { error: 'invalid_client', error_description: 'Unknown client_id' })
		return
	}

	// The allowlist can change after a registration, so both have to agree with the address.
	if (!registeredUris.includes(redirect_uri) || !isAllowedRedirectUri(redirect_uri, redirectUriPolicy)) {
		sendSignInError(req, res, 'incomplete', { error: 'invalid_request', error_description: 'redirect_uri not registered or not permitted' })
		return
	}

	const code = OAuthStore.createCode({ clientId: client_id, redirectUri: redirect_uri, codeChallenge: code_challenge })

	const redirectUrl = new URL(redirect_uri)

	redirectUrl.searchParams.set('code', code)

	if (state) redirectUrl.searchParams.set('state', state)

	res.redirect(302, redirectUrl.toString())
})

function sendTokens(res: Response, clientId: string, signInId: string): void {
	res.set('Cache-Control', 'no-store').json({
		access_token: signAccessToken(signInId, Config.baseUrl, `${Config.baseUrl}/mcp`, Config.jwtSecret),
		token_type: 'Bearer',
		expires_in: ACCESS_TOKEN_TTL_S,
		refresh_token: issueRefreshToken(clientId, signInId, Config.jwtSecret)
	})
}

// OAuth 2.1 token endpoint
router.post('/mcp/oauth/token', (req: Request, res: Response) => {
	const body = (req.body ?? {}) as Record<string, unknown>
	const { grant_type, code, redirect_uri, code_verifier, client_id, refresh_token } = body as Record<string, string>

	if (grant_type === 'refresh_token') {
		if (typeof client_id !== 'string' || !readClientId(client_id, Config.jwtSecret)) {
			// Clients register again on this answer, which is what helps after the signing secret has changed.
			res.status(401).json({ error: 'invalid_client', error_description: 'Unknown client_id' })
			return
		}
		const signInId = typeof refresh_token === 'string' ? readRefreshToken(refresh_token, client_id, Config.jwtSecret) : null
		if (signInId === null) {
			res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token expired, invalid, or issued to another client' })
			return
		}
		sendTokens(res, client_id, signInId)
		return
	}

	if (grant_type !== 'authorization_code') {
		res.status(400).json({ error: 'unsupported_grant_type' })
		return
	}

	if (![code, redirect_uri, code_verifier].every(value => typeof value === 'string' && value !== '') || !code || !redirect_uri || !code_verifier) {
		res.status(400).json({ error: 'invalid_request', error_description: 'Missing required parameters' })
		return
	}

	const entry = OAuthStore.consumeCode(code)
	if (!entry) {
		res.status(400).json({ error: 'invalid_grant', error_description: 'Code expired or invalid' })
		return
	}

	// A client that names itself has to be the one the code was issued to. One that does not is known by the verifier below.
	if (client_id !== undefined && client_id !== entry.clientId) {
		res.status(400).json({ error: 'invalid_grant', error_description: 'client_id mismatch' })
		return
	}

	if (entry.redirectUri !== redirect_uri) {
		res.status(400).json({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' })
		return
	}

	if (!verifyPkce(code_verifier, entry.codeChallenge)) {
		res.status(400).json({ error: 'invalid_grant', error_description: 'PKCE verification failed' })
		return
	}

	sendTokens(res, entry.clientId, randomUUID())
})

export { router as oauthRouter }
