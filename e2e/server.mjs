/**
 * Serves a built web app and the API on one origin, the way the deployed site does: compressed files, unknown paths
 * answered with index.html, the same security headers, /api passed on. Nothing here can reach another host than the API it is given.
 *
 *   node e2e/server.mjs --dist apps/web/dist --port 47173 --api http://127.0.0.1:47080 [--ratings]
 *
 * --ratings adds made-up Studolog ratings to the course answers. The real ones need a partner key, and Studolog must
 * never be asked by a test.
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import { securityHeaders } from '../apps/web/security-headers.mjs'

const { values } = parseArgs({
	options: {
		dist: { type: 'string', default: 'apps/web/dist' },
		port: { type: 'string', default: '47173' },
		api: { type: 'string', default: 'http://127.0.0.1:47080' },
		ratings: { type: 'boolean', default: false }
	}
})

const root = resolve(values.dist)
const api = new URL(values.api)

const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.webp': 'image/webp',
	'.ico': 'image/x-icon',
	'.xml': 'application/xml',
	'.txt': 'text/plain; charset=utf-8',
	'.woff2': 'font/woff2',
	'.webmanifest': 'application/manifest+json'
}
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.xml', '.txt', '.webmanifest'])
const compressed = new Map()

const DIFFICULTIES = ['dávačka', 'lehké', 'střední', 'těžké', 'mordor']

/** The same course always gets the same rating, and about a third have none. */
function ratingOf(ident) {
	let hash = 7
	for (const char of ident) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
	if (hash % 3 === 0) return null
	return { score: 2 + (hash % 31) / 10, difficulty: DIFFICULTIES[hash % DIFFICULTIES.length] }
}

function addRatings(body) {
	const answer = JSON.parse(body)
	if (Array.isArray(answer.data)) for (const course of answer.data) if (course?.ident) course.studolog = ratingOf(course.ident)
	return JSON.stringify(answer)
}

const acceptsGzip = req => String(req.headers['accept-encoding'] ?? '').includes('gzip')

function passToApi(req, res) {
	const path = req.url.slice('/api'.length) || '/'
	const wantsRatings = values.ratings && req.method === 'POST' && path === '/courses'
	const headers = { ...req.headers, host: api.host }
	if (wantsRatings) delete headers['accept-encoding']

	const upstream = request({ hostname: api.hostname, port: api.port, path, method: req.method, headers }, answer => {
		if (!wantsRatings || answer.statusCode !== 200) {
			res.writeHead(answer.statusCode, answer.headers)
			answer.pipe(res)
			return
		}
		const chunks = []
		answer.on('data', chunk => chunks.push(chunk))
		answer.on('end', () => {
			const body = Buffer.from(addRatings(Buffer.concat(chunks).toString('utf8')))
			const gzip = acceptsGzip(req)
			const sent = gzip ? gzipSync(body) : body
			const { 'content-length': _length, 'transfer-encoding': _encoding, etag: _etag, ...kept } = answer.headers
			res.writeHead(200, { ...kept, ...(gzip ? { 'content-encoding': 'gzip' } : {}), 'content-length': sent.length })
			res.end(sent)
		})
	})
	upstream.on('error', () => {
		if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' })
		res.end('{"type":"BAD_GATEWAY"}')
	})
	res.on('close', () => upstream.destroy())
	req.pipe(upstream)
}

function sendFile(req, res, file) {
	const extension = extname(file)
	const headers = {
		...securityHeaders(readFileSync(join(root, 'index.html'), 'utf8')),
		'content-type': TYPES[extension] ?? 'application/octet-stream',
		'cache-control': file.includes('assets') ? 'public, max-age=31536000, immutable' : 'no-cache'
	}
	if (COMPRESSIBLE.has(extension) && acceptsGzip(req)) {
		const key = `${file}:${statSync(file).mtimeMs}`
		if (!compressed.has(key)) compressed.set(key, gzipSync(readFileSync(file)))
		const body = compressed.get(key)
		res.writeHead(200, { ...headers, 'content-encoding': 'gzip', 'content-length': body.length, vary: 'accept-encoding' })
		res.end(body)
		return
	}
	res.writeHead(200, headers)
	createReadStream(file).pipe(res)
}

createServer((req, res) => {
	if (req.url === '/api' || req.url.startsWith('/api/')) return passToApi(req, res)

	const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
	const file = normalize(join(root, path))
	if (!file.startsWith(root)) {
		res.writeHead(403).end()
		return
	}
	if (existsSync(file) && statSync(file).isFile()) return sendFile(req, res, file)
	if (path.startsWith('/assets/')) {
		res.writeHead(404).end()
		return
	}
	sendFile(req, res, join(root, 'index.html'))
}).listen(Number(values.port), '127.0.0.1', () => {
	console.log(`http://localhost:${values.port} -> ${root}, /api -> ${values.api}`)
})
