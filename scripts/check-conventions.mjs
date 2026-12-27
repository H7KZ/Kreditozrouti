#!/usr/bin/env node
/**
 * Checks the repository conventions that ESLint and Prettier cannot see.
 *
 * - Typography: no ellipsis, em or en dash, arrow, multiplication sign, curly quote or irregular space in code
 *   comments, developer Markdown, config or scripts. String literals and user-facing files are not checked.
 * - Record ids: no ADR, plan, ticket, chunk or issue ids in code, config or scripts; the reason goes in words.
 * - Mojibake: no UTF-8 text decoded as Windows-1252 anywhere, strings included.
 * - Links: every relative link in tracked Markdown resolves to a tracked path.
 * - TSDoc: every top-level export of packages/{core,logger,types}/src carries a doc comment.
 *
 * A line holding `conventions: allow` is skipped; for TSDoc, put it in a comment directly above the export.
 * Rules and allowed paths: docs/engineering/CONVENTIONS.md.
 *
 * Usage (from anywhere inside the repo):
 *   node scripts/check-conventions.mjs [paths...]            # counts per area and rule
 *   node scripts/check-conventions.mjs --list [paths...]     # every finding as `path:line rule: match`
 *   node scripts/check-conventions.mjs --strict [--list]     # exit 1 on any finding
 * Paths are repository-relative prefixes that limit the scan.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const ts = createRequire(path.join(ROOT, 'package.json'))('typescript')
const args = process.argv.slice(2)
const STRICT = args.includes('--strict')
const LIST = args.includes('--list')
const SCOPES = args.filter(arg => !arg.startsWith('--')).map(arg => arg.replaceAll('\\', '/').replace(/^\.\//u, ''))
const ALLOW = 'conventions: allow'

const TYPOGRAPHY = /[\u2026\u2014\u2013\u2192\u2190\u21D2\u00D7\u2018\u2019\u201C\u201D\u00A0\u2000-\u200B\u202F\u205F\u3000\uFEFF]/u
// UTF-8 decoded as Windows-1252 or Latin-1: a lead byte followed by a continuation character ("â€", "Ã©").
const MOJIBAKE =
	/[\u00C2-\u00C5\u00E2][\u0080-\u00BF\u20AC\u201A-\u201E\u2020-\u2022\u2026\u2030\u2039\u203A\u2122\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC]/u
const RECORD_ID = /\b(?:ADR[ -]?\d{1,4}|SEC-\d+[a-z]?|ticket #?\d+|chunk \d+|plan [A-Z]?\d+|issue #?\d+)\b/iu

// User-facing copy, exact domain text, fixtures, generated or vendored files, and work owned elsewhere.
const SKIP = [
	/^fixtures\//u,
	/^e2e\/seed\/courses\.json$/u,
	/^deployment\/vendor\//u,
	/^deployment\/toolkit/u,
	/^deployment\/observability\/grafana\/dashboards\//u,
	/^docs\/dev\//u,
	/^apps\/web\/src\/(?:pages\/docs|legal|locales)\//u,
	/^apps\/web\/(?:index\.html|public\/)/u,
	/(?:^|\/)pnpm-lock\.yaml$/u,
	/\.(?:png|ico|jpg|jpeg|gif|svg|webp|pdf|woff2?|tsbuildinfo|lock)$/u
]
// Files that name the banned characters to define the rule, and archived material kept as written.
const TYPOGRAPHY_EXEMPT_FILES = new Set(['docs/engineering/CONVENTIONS.md', 'scripts/check-conventions.mjs'])
const typographyExempt = file => TYPOGRAPHY_EXEMPT_FILES.has(file) || file.startsWith('docs/archive/')
const CODE = /\.(?:ts|mts|cts|js|mjs|cjs|vue)$/u
const TEXT = /(?:\.(?:md|ya?ml|sh|py|json|css|conf|toml|example|alloy|tmpl|sql)|Makefile|Dockerfile|\.gitignore|\.prettierignore|\.editorconfig)$/u

const TSDOC_SCOPE = /^packages\/(?:core|logger|types)\/src\/.*(?<!\.test)\.ts$/u

const findings = []
const report = (file, line, kind, text) => {
	if (!text.includes(ALLOW)) findings.push({ file, line, kind, text: text.trim().slice(0, 120) })
}

/** Line number of a character offset. */
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length

/**
 * Comment ranges and string literal ranges of a script, from a full parse.
 *
 * A bare token scanner loses its place after a template literal with substitutions, so it would misread
 * later code as comments or miss real ones.
 */
function scriptRanges(source, fileName = 'file.ts') {
	const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true)
	const comments = new Map()
	const strings = []
	const STRING_KINDS = new Set([
		ts.SyntaxKind.StringLiteral,
		ts.SyntaxKind.NoSubstitutionTemplateLiteral,
		ts.SyntaxKind.TemplateHead,
		ts.SyntaxKind.TemplateMiddle,
		ts.SyntaxKind.TemplateTail
	])
	const addComments = ranges => ranges?.forEach(range => comments.set(range.pos, range))
	const visit = node => {
		addComments(ts.getLeadingCommentRanges(source, node.pos))
		addComments(ts.getTrailingCommentRanges(source, node.end))
		if (STRING_KINDS.has(node.kind)) strings.push({ pos: node.getStart(sourceFile), end: node.end })
		node.getChildren(sourceFile).forEach(visit)
	}
	visit(sourceFile)
	return { comments: [...comments.values()].sort((a, b) => a.pos - b.pos), strings }
}

function checkScriptComments(file, source, lineOffset) {
	const { comments, strings } = scriptRanges(source, file.replace(/\.vue$/u, '.ts'))
	for (const range of comments) {
		const text = source.slice(range.pos, range.end)
		const line = lineAt(source, range.pos) + lineOffset
		if (TYPOGRAPHY.test(text) && !typographyExempt(file)) report(file, line, 'typography', text)
		if (RECORD_ID.test(text)) report(file, line, 'record id', text)
	}
	for (const range of strings) {
		const text = source.slice(range.pos, range.end)
		if (RECORD_ID.test(text)) report(file, lineAt(source, range.pos) + lineOffset, 'record id', text)
	}
}

/** Name of an exported top-level statement, for the report. */
function exportName(statement) {
	if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.map(d => d.name.getText()).join(', ')
	return statement.name?.getText() ?? 'default'
}

const KYSELY_ROW_TYPES = new Set(['Selectable', 'Insertable', 'Updateable'])

/**
 * Whether a type alias only derives from another declaration, so the doc belongs on that declaration:
 * a Kysely row type of a table (`Selectable<FacultyTable> & ...`), the union of a values array
 * (`(typeof DayValues)[number]`), or an instantiation of a generic from the same file (`Faculty<Course>`).
 */
function isDerivedAlias(statement, localNames) {
	if (!ts.isTypeAliasDeclaration(statement)) return false
	const type = ts.isIntersectionTypeNode(statement.type) ? statement.type.types[0] : statement.type
	if (ts.isTypeReferenceNode(type)) {
		const name = type.typeName.getText()
		return KYSELY_ROW_TYPES.has(name) || (localNames.has(name) && Boolean(type.typeArguments?.length))
	}
	if (ts.isIndexedAccessTypeNode(type)) {
		const object = ts.isParenthesizedTypeNode(type.objectType) ? type.objectType.type : type.objectType
		return ts.isTypeQueryNode(object) && localNames.has(object.exprName.getText()) && type.indexType.kind === ts.SyntaxKind.NumberKeyword
	}
	return false
}

const isExported = statement =>
	ts.canHaveModifiers(statement) && Boolean(ts.getModifiers(statement)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword))

/**
 * Top-level exports without a doc comment. Re-exports (`export ... from`, `export { x }`) document nothing
 * themselves, and derived aliases take their doc from their source, so both are skipped.
 */
function checkTsdoc(file, source) {
	const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
	const localNames = new Set(sourceFile.statements.filter(isExported).flatMap(statement => exportName(statement).split(', ')))
	for (const statement of sourceFile.statements) {
		if (!isExported(statement) || isDerivedAlias(statement, localNames)) continue
		const leading = (ts.getLeadingCommentRanges(source, statement.pos) ?? []).map(range => source.slice(range.pos, range.end))
		if (leading.some(comment => comment.startsWith('/**') || comment.includes(ALLOW))) continue
		report(file, lineAt(source, statement.getStart(sourceFile)), 'missing tsdoc', exportName(statement))
	}
}

function checkCode(file, text) {
	if (text.charCodeAt(0) === 0xfeff) report(file, 1, 'byte order mark', 'remove the UTF-8 BOM')
	if (TSDOC_SCOPE.test(file)) checkTsdoc(file, text)
	if (!file.endsWith('.vue')) return checkScriptComments(file, text, 0)
	for (const match of text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gu)) {
		checkScriptComments(file, match[1], lineAt(text, match.index) - 1)
	}
	for (const match of text.matchAll(/<!--[\s\S]*?-->/gu)) {
		if (TYPOGRAPHY.test(match[0])) report(file, lineAt(text, match.index), 'typography', match[0])
		if (RECORD_ID.test(match[0])) report(file, lineAt(text, match.index), 'record id', match[0])
	}
}

function checkText(file, text) {
	const isMarkdown = file.endsWith('.md')
	text.split('\n').forEach((line, index) => {
		if (!typographyExempt(file) && TYPOGRAPHY.test(line)) report(file, index + 1, 'typography', line)
		if (!isMarkdown && RECORD_ID.test(line)) report(file, index + 1, 'record id', line)
	})
	if (isMarkdown) checkLinks(file, text)
}

function checkLinks(file, text) {
	const withoutFences = text.replace(/```[\s\S]*?```/gu, match => match.replace(/[^\n]/gu, ' '))
	for (const match of withoutFences.matchAll(/\]\(([^)\s]+)\)/gu)) {
		const target = match[1].split('#')[0]
		if (!target || /^(?:[a-z]+:|\/)/iu.test(target)) continue
		if (!existsSync(path.join(ROOT, path.dirname(file), decodeURIComponent(target)))) {
			report(file, lineAt(withoutFences, match.index), 'broken link', match[1])
		}
	}
}

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
	.split('\n')
	.filter(file => file && !SKIP.some(pattern => pattern.test(file)) && existsSync(path.join(ROOT, file)))
	.filter(file => !SCOPES.length || SCOPES.some(scope => file === scope || file.startsWith(scope.endsWith('/') ? scope : `${scope}/`)))

for (const file of files) {
	if (!CODE.test(file) && !TEXT.test(file)) continue
	const text = readFileSync(path.join(ROOT, file), 'utf8')
	if (!TYPOGRAPHY_EXEMPT_FILES.has(file)) {
		text.split('\n').forEach((line, index) => MOJIBAKE.test(line) && report(file, index + 1, 'mojibake', line))
	}
	if (CODE.test(file)) checkCode(file, text)
	else checkText(file, text)
}

if (LIST) {
	for (const { file, line, kind, text } of findings) console.log(`${file}:${line} ${kind}: ${text}`)
} else {
	// Area: the package (`apps/api`, `packages/core`) or top-level folder a file belongs to.
	const counts = new Map()
	for (const { file, kind } of findings) {
		const parts = file.split('/')
		const area = ['apps', 'packages'].includes(parts[0]) && parts.length > 2 ? parts.slice(0, 2).join('/') : parts.length > 1 ? parts[0] : '.'
		const key = `${area}\t${kind}`
		counts.set(key, (counts.get(key) ?? 0) + 1)
	}
	for (const [key, count] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`${String(count).padStart(5)}  ${key.replace('\t', '  ')}`)
}
console.error(`check-conventions: ${findings.length} finding(s)`)
process.exit(findings.length && STRICT ? 1 : 0)
