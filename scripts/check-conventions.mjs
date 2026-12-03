#!/usr/bin/env node
/**
 * Checks the repository conventions that ESLint and Prettier cannot see.
 *
 * - Typography: no ellipsis, em or en dash, arrow, multiplication sign, curly quote or irregular space in code
 *   comments, developer Markdown, config or scripts. String literals and user-facing files are not checked.
 * - Record ids: no ADR, plan, ticket, chunk or issue ids in code, config or scripts; the reason goes in words.
 * - Links: every relative link in tracked Markdown resolves to a tracked path.
 *
 * Rules and allowed paths: docs/engineering/CONVENTIONS.md.
 *
 * Usage (from anywhere inside the repo):
 *   node scripts/check-conventions.mjs          # exit 1 on any finding
 *   node scripts/check-conventions.mjs --warn   # report only
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const ts = createRequire(path.join(ROOT, 'package.json'))('typescript')
const WARN_ONLY = process.argv.includes('--warn')

const TYPOGRAPHY = /[\u2026\u2014\u2013\u2192\u2190\u21D2\u00D7\u2018\u2019\u201C\u201D\u00A0\u2000-\u200B\u202F\u205F\u3000\uFEFF]/u
const RECORD_ID = /\b(?:ADR[ -]?\d{1,4}|SEC-\d+[a-z]?|ticket #?\d+|chunk \d+|plan [A-Z]?\d+|issue #?\d+)\b/iu

// User-facing copy, exact domain text, fixtures, generated or vendored files, and work owned elsewhere.
const SKIP = [
	/^fixtures\//u,
	/^deployment\/vendor\//u,
	/^deployment\/toolkit/u,
	/^deployment\/monitoring\/grafana\/dashboards\//u,
	/^docs\/dev\//u,
	/^apps\/web\/src\/(?:pages\/docs|legal|locales)\//u,
	/^apps\/api\/src\/I18n\//u,
	/^apps\/web\/(?:index\.html|public\/)/u,
	/(?:^|\/)pnpm-lock\.yaml$/u,
	/\.(?:png|ico|jpg|jpeg|gif|svg|webp|pdf|woff2?|tsbuildinfo|lock)$/u
]
// Files that name the banned characters to define the rule, and archived material kept as written.
const TYPOGRAPHY_EXEMPT_FILES = new Set(['docs/engineering/CONVENTIONS.md', 'scripts/check-conventions.mjs'])
const typographyExempt = file => TYPOGRAPHY_EXEMPT_FILES.has(file) || file.startsWith('docs/archive/')
const CODE = /\.(?:ts|mts|cts|js|mjs|cjs|vue)$/u
const TEXT = /(?:\.(?:md|ya?ml|sh|py|json|css|conf|toml|example|alloy|tmpl|sql)|Makefile|Dockerfile|\.gitignore|\.prettierignore|\.editorconfig)$/u

const findings = []
const report = (file, line, kind, text) => findings.push(`${file}:${line} ${kind}: ${text.trim().slice(0, 120)}`)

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

function checkCode(file, text) {
	if (text.charCodeAt(0) === 0xfeff) report(file, 1, 'byte order mark', 'remove the UTF-8 BOM')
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

for (const file of files) {
	if (!CODE.test(file) && !TEXT.test(file)) continue
	const text = readFileSync(path.join(ROOT, file), 'utf8')
	if (CODE.test(file)) checkCode(file, text)
	else checkText(file, text)
}

for (const finding of findings) console.error(finding)
console.error(`check-conventions: ${findings.length} finding(s)${WARN_ONLY && findings.length ? ' (warning mode)' : ''}`)
process.exit(findings.length && !WARN_ONLY ? 1 : 0)
