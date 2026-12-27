#!/usr/bin/env node
/**
 * Fails when a new migration removes or changes something (expand-only migrations).
 *
 * The api migrates on boot, and the toolkit rolls a failed release back to the previous images
 * automatically. The previous code then runs against the new schema, so a release may only add:
 * tables, nullable columns or columns with defaults, indexes. Drops and renames wait for a later
 * release, once nothing that could be rolled back to still reads them. Migrations up to BASELINE
 * predate the rule. A deliberate exception carries the comment
 * `// migration-lint: allow-destructive <reason>` in the file (and a maintenance window).
 *
 * Reads everything in the file except `down`: calls by name, so the helpers in migrations/utils.ts and those a migration
 * defines itself count, and the text of raw SQL. Rows that a migration updates are not judged; no text shows whether the
 * previous release can read the new values.
 *
 * Usage (from anywhere inside the repo, any shell):
 *   node scripts/migration-lint.mjs [folder]
 */
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ts = createRequire(import.meta.url)('typescript')

const MIGRATIONS = process.argv[2] ?? fileURLToPath(new URL('../apps/api/src/Database/migrations/', import.meta.url))
const BASELINE = '20261005000002'
const FILE = /^(\d{14})_.+\.ts$/
const ALLOW = /\/\/ migration-lint: allow-destructive \S/

/** `delete` and `replace` alone are methods of collections and strings. */
const DESTRUCTIVE_CALL = /^(?:(?:drop|rename|modify|truncate|remove|delete|replace)[A-Z]\w*|truncate|alterColumn|setSchema)$/
const DESTRUCTIVE_SQL = [
	/\bDROP\b/i,
	/\bRENAME\b/i,
	/\bMODIFY\b/i,
	/\bCHANGE\s+\S+\s+\S/i,
	/\bALTER\s+COLUMN\b/i,
	/\bCONVERT\s+TO\b/i,
	// TRUNCATE(number, digits) is a function.
	/\bTRUNCATE\b(?!\s*\()/i,
	/(?<!\bON\s)\bDELETE\b/i,
	/\bREPLACE\s+INTO\b/i
]
/** What fills an interpolated place in raw SQL. */
const PLACEHOLDER = 'x'

const nameOf = callee => (ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : '')

const isDown = node =>
	(ts.isFunctionDeclaration(node) && node.name?.text === 'down') ||
	(ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText() === 'down'))

function sqlText(node) {
	if (ts.isStringLiteralLike(node)) return node.text
	if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map(span => PLACEHOLDER + span.literal.text).join('')
	return null
}

/** A row that the previous release inserts has no value for a column it does not know. */
function requiresUnknownColumn(sql) {
	if (/\bCREATE\s+TABLE\b/i.test(sql)) return false
	return sql
		.replace(/\([\d\s,]*\)|'[^']*'/g, '')
		.split(/[,()]/)
		.some(clause => /(?<!\bIS\s)\bNOT\s+NULL\b/i.test(clause) && !/\b(?:DEFAULT|AUTO_INCREMENT|GENERATED)\b/i.test(clause))
}

/** `.addColumn(...)` with `notNull()` and no default, unless the table is created in the same chain. */
function addsRequiredColumn(call) {
	const builder = call.arguments[2]?.getText() ?? ''
	if (!/\.(?:notNull|primaryKey)\(/.test(builder) || /\.(?:defaultTo|autoIncrement|generated\w+)\(/.test(builder)) return false
	for (let node = call.expression; ts.isPropertyAccessExpression(node) || ts.isCallExpression(node); node = node.expression) {
		if (ts.isCallExpression(node) && nameOf(node.expression) === 'createTable') return false
	}
	return true
}

function problemsOf(source) {
	const problems = []
	const visit = node => {
		if (isDown(node)) return
		if (ts.isCallExpression(node)) {
			const name = nameOf(node.expression)
			if (DESTRUCTIVE_CALL.test(name)) problems.push([node, `${name}() removes or changes something`])
			if (name === 'addColumn' && addsRequiredColumn(node)) problems.push([node, 'a required column needs a default'])
		}
		const sql = sqlText(node)?.replace(/\s+/g, ' ')
		if (sql) {
			const match = DESTRUCTIVE_SQL.map(pattern => pattern.exec(sql)).find(Boolean)
			if (match) problems.push([node, `"${match[0]}" removes or changes something`])
			if (requiresUnknownColumn(sql)) problems.push([node, 'a required column needs a default'])
		}
		ts.forEachChild(node, visit)
	}
	visit(source)
	return problems.map(([node, reason]) => `${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${reason}`)
}

let failures = 0
for (const file of readdirSync(MIGRATIONS).sort()) {
	const stamp = FILE.exec(file)?.[1]
	if (!stamp || stamp <= BASELINE) continue
	const text = readFileSync(join(MIGRATIONS, file), 'utf8')
	if (ALLOW.test(text)) continue
	for (const problem of problemsOf(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true))) {
		console.error(`${file}:${problem}: migrations must only add (see scripts/migration-lint.mjs)`)
		failures += 1
	}
}
if (failures > 0) process.exitCode = 1
else console.log('migration-lint: every new migration only adds')
