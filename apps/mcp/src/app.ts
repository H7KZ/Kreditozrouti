import type { Catalogue } from '@mcp/Catalogue/Catalogue'
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js'
import type { Express, NextFunction, Request, Response } from 'express'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import Config, { SITE_URL } from '@mcp/Config/Config'
import { limitRequests } from '@mcp/Limits/limitRequests'
import { logger } from '@mcp/Logger/logger'
import { verifyAccessToken } from '@mcp/OAuth/OAuthJWT'
import { oauthRouter } from '@mcp/OAuth/OAuthRoutes'
import { isBrowser, pageLanguage } from '@mcp/OAuth/SignInErrorPage'
import { createServer } from '@mcp/server'

/** Every refusal says where to sign in: a client whose token has ended starts from there again. */
const SIGN_IN_PLACE = `resource_metadata="${Config.baseUrl}/.well-known/oauth-protected-resource"`

// Bearer token validation - require valid JWT from our OAuth flow
function requireBearer(req: Request, res: Response, next: NextFunction): void {
	const auth = req.headers.authorization
	if (!auth?.startsWith('Bearer ')) {
		res.status(401).set('WWW-Authenticate', `Bearer ${SIGN_IN_PLACE}`).json({ error: 'unauthorized', error_description: 'Bearer token required' })
		return
	}
	const token = auth.slice(7)
	const payload = verifyAccessToken(token, Config.jwtSecret, {
		issuer: Config.baseUrl,
		audience: `${Config.baseUrl}/mcp`
	})
	if (!payload) {
		res.status(401)
			.set('WWW-Authenticate', `Bearer realm="${Config.baseUrl}", error="invalid_token", ${SIGN_IN_PLACE}`)
			.json({ error: 'invalid_token', error_description: 'Token expired or invalid' })
		return
	}
	res.locals.signInId = payload.sub
	next()
}

/** Express itself would answer with a page and write the whole error to the log, and the error of a broken body holds the body. */
function answerError(error: unknown, _req: Request, res: Response, next: NextFunction): void {
	if (res.headersSent) {
		next(error)
		return
	}
	const status = error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : 500
	if (status >= 500) logger.error({ err: error }, 'mcp.request_failed')
	const answer =
		status >= 500
			? { code: -32_603, message: 'The server failed. Try again in a minute.' }
			: { code: status === 400 ? -32_700 : -32_600, message: status === 400 ? 'The request is not valid JSON.' : 'The request was refused.' }
	res.status(status).json({ jsonrpc: '2.0', id: null, error: answer })
}

export function createApp(catalogue: Catalogue): Express {
	const app: Express = express()

	app.set('trust proxy', Config.trustedProxyHops)

	app.use(express.json())

	// Token endpoint receives application/x-www-form-urlencoded (RFC 6749)
	app.use(express.urlencoded({ extended: false }))

	// A flood of sign-ins must not grow the store of codes. The discovery routes only read, so they are left out.
	const oauthLimiter = rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false })
	app.use(['/mcp/oauth/register', '/mcp/oauth/authorize', '/mcp/oauth/token'], oauthLimiter)
	app.use(oauthRouter)

	app.post('/mcp', requireBearer, limitRequests(), async (req, res) => {
		const server = createServer(catalogue)
		const transport = new StreamableHTTPServerTransport({
			sessionIdGenerator: undefined // stateless - no session IDs
		})
		await server.connect(transport)
		// The tools share their computing time by address.
		const auth: AuthInfo = { token: '', clientId: String(res.locals.signInId), scopes: [], extra: { address: res.locals.address } }
		await transport.handleRequest(Object.assign(req, { auth }), res, req.body)
	})

	// People open the address from the guide to see whether it works. Clients ask here for a stream, which a
	// stateless server does not have: 405 is the answer the protocol gives for that.
	app.all('/mcp', (req, res) => {
		if (req.method === 'GET' && isBrowser(req)) {
			res.redirect(302, `${SITE_URL}/docs/${pageLanguage(req)}/mcp`)
			return
		}
		res.status(405)
			.set('Allow', 'POST')
			.json({ jsonrpc: '2.0', id: null, error: { code: -32_000, message: 'Method not allowed. Send MCP requests with POST.' } })
	})

	const health = { status: 'ok', version: Config.build.version, commit: Config.build.commit }

	app.get('/health', (_req, res) => {
		res.json(health)
	})

	// Traefik only routes PathPrefix(/mcp) to this service, so the monitoring blackbox probe
	// needs a health check under that prefix rather than the container-internal /health above.
	app.get('/mcp/health', (_req, res) => {
		res.json(health)
	})

	app.use(answerError)

	return app
}
