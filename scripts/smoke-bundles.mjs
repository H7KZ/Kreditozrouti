#!/usr/bin/env node
// Smoke test for the built deployables (run after `pnpm build`): every bare import in each app's compiled output must resolve
// the way Node resolves it in the container, and CommonJS output must be able to load it. A dependency major that drops its
// CommonJS entry (ERR_PACKAGE_PATH_NOT_EXPORTED) or its main file crashes the image at startup; type-check and unit tests
// never see that. Usage: node --experimental-import-meta-resolve scripts/smoke-bundles.mjs [api|scraper|mcp ...]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { builtinModules, createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// --built-only skips an app with no dist: `verify:affected` builds only the apps a change touches.
const builtOnly = process.argv.includes('--built-only')
const named = process.argv.slice(2).filter(arg => arg !== '--built-only')
const apps = named.length ? named : ['api', 'scraper', 'mcp']
const builtins = new Set(builtinModules)

function walk(directory, files = [], pattern = /\.(c|m)?js$/) {
	for (const name of readdirSync(directory)) {
		if (name === 'node_modules') continue
		const path = join(directory, name)
		if (statSync(path).isDirectory()) walk(path, files, pattern)
		else if (pattern.test(name)) files.push(path)
	}
	return files
}

function packageName(specifier) {
	const parts = specifier.split('/')
	return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

function specifiersOf(source) {
	const found = new Set()
	for (const match of source.matchAll(/(?:require\(|import\(|\bfrom\s+|\bimport\s+)(['"])([^'"]+)\1/g)) found.add(match[2])
	return [...found]
		.filter(spec => /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*(\/\S*)?$/.test(spec))
		.filter(
			spec =>
				!spec.startsWith('.') &&
				!spec.startsWith('/') &&
				!spec.startsWith('node:') &&
				!builtins.has(packageName(spec)) &&
				!spec.startsWith('@kreditozrouti/') &&
				!spec.startsWith('@api/') &&
				!spec.startsWith('@scraper/')
		)
}

const failures = []
let checked = 0
for (const app of apps) {
	const appDir = join(root, 'apps', app)
	const dist = join(appDir, 'dist')
	if (!existsSync(dist)) {
		if (builtOnly) continue
		failures.push(`${app}: no dist directory (run the build first)`)
		continue
	}
	const esm = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8')).type === 'module'
	const seen = new Set()
	for (const file of walk(dist)) {
		for (const spec of specifiersOf(readFileSync(file, 'utf8'))) {
			if (seen.has(spec)) continue
			seen.add(spec)
			checked++
			try {
				if (esm) import.meta.resolve(spec, pathToFileURL(file).href)
				else createRequire(file)(spec)
			} catch (error) {
				failures.push(`${app}: ${spec} (from ${file.slice(root.length + 1)}): ${error.code ?? 'ERROR'} ${String(error.message).split('\n')[0]}`)
			}
		}
	}
}

// MySQL 9 needs allowPublicKeyRetrieval on every mysql2 connection (cold auth cache, no TLS), or the app crash-loops after a
// MySQL restart. Every file that creates a pool or connection must take its options from
// mysqlPoolOptions (a service) or mysqlConnectionOptions (a single connection).
const SAFE_OPTIONS = /\bmysql(?:Pool|Connection)Options\(/
const POOL_CALL = /\bcreate(?:Pool|Connection|PoolCluster)\s*\(/
for (const area of ['apps', 'packages']) {
	for (const name of readdirSync(join(root, area))) {
		const src = join(root, area, name, 'src')
		if (!existsSync(src)) continue
		for (const file of walk(src, [], /\.(c|m)?ts$/)) {
			const source = readFileSync(file, 'utf8')
			if (/from ['"]mysql2/.test(source) && POOL_CALL.test(source) && !SAFE_OPTIONS.test(source)) {
				failures.push(
					`${file.slice(root.length + 1)}: creates a mysql2 pool or connection without mysqlPoolOptions or mysqlConnectionOptions (allowPublicKeyRetrieval)`
				)
			}
		}
	}
}
const helper = join(root, 'packages/core/dist/db/index.js')
if (existsSync(helper)) {
	const { mysqlConnectionOptions, mysqlPoolOptions } = await import(pathToFileURL(helper).href)
	const options = mysqlConnectionOptions('mysql://u:p@h:3306/d?sslmode=disable&schema=public&connectTimeout=5')
	if (options.allowPublicKeyRetrieval !== true) failures.push('mysqlConnectionOptions: allowPublicKeyRetrieval is not true')
	if (mysqlPoolOptions('api', 'mysql://u:p@h:3306/d').allowPublicKeyRetrieval !== true) failures.push('mysqlPoolOptions: allowPublicKeyRetrieval is not true')
	if (/sslmode|schema/.test(options.uri) || !options.uri.includes('connectTimeout=5')) failures.push(`mysqlConnectionOptions: unexpected uri ${options.uri}`)
}

if (failures.length) {
	console.error(`smoke-bundles: ${failures.length} failure(s)\n${failures.join('\n')}`)
	process.exit(1)
}
console.log(`smoke-bundles: ${checked} imports of ${apps.join(', ')} resolve`)
