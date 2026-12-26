export interface ParsedPrerequisites {
	/** Every course that some way of meeting the condition names. One of them may be enough: `required_course_groups` decides. */
	blocked_by_course_idents: string[] | null
	excluded_after_course_idents: string[] | null
	concurrent_exclusion_idents: string[] | null
	recommended_before_course_idents: string[] | null
	/** One completed course out of each group is required. Null when no completed course is certain to be required. */
	required_course_groups: string[][] | null
}

/** `other` stands for a condition that completed courses cannot decide: a faculty, a program, an unreadable code. */
type Condition = { kind: 'after' | 'with'; banned: boolean; codes: string[] } | { kind: 'other' } | { kind: 'all' | 'any'; parts: Condition[] }

interface Token {
	kind: 'open' | 'close' | 'after' | 'with' | 'other'
	banned: boolean
	/** Text up to the next token: the course code and name, then the word that joins the next condition. */
	tail: string
}

const COURSE_CODE_RE = /\b\d[A-Z]{2,4}\s?\d{3}\b/gi

/** A condition starts with its code, sometimes behind the faculty (`FIS:4ST201`). Other forms than above: `55F750`, `6BSTD1`, `TVSBAD`. */
const LEADING_CODE_RE = /^\s*(?:[A-Z]{2,5}:)?((?=[A-Z_]*\d)(?=[\d_]*[A-Z])[0-9A-Z_]{3,10}|[A-Z]{5,10})\b(?!\s\d{3}\b)/

// A bracket only counts in front of a condition. Any other one belongs to a course name.
const TOKEN_RE =
	/(?<banned>nelze\s*)?(?:(?<open>\((?=\s*(?:\(|nelze|stud)))|(?<after>studovat\s+po\s+absolvov[aá]n[ií])|(?<with>studovat\s+sou[cč]asn[eě]\s+s\b)|(?<other>studovat\s+na\s+fakult|student))|(?<name>\()|(?<close>\))/gi

/** More combinations than any real text has. Above it the condition counts as undecided. */
const MAX_GROUPS = 20

/** Far above any real text. Brackets are read recursively, and one broken page must not stop the api from starting. */
const MAX_BRACKETS = 200

function extractCodes(text: string): string[] {
	return [...new Set([...text.matchAll(COURSE_CODE_RE)].map(match => match[0].replace(/\s/, '')))]
}

function extractConditionCodes(text: string): string[] {
	const leading = LEADING_CODE_RE.exec(text)?.[1]
	return [...new Set([...(leading ? [leading] : []), ...extractCodes(text)])]
}

function tokenize(text: string): Token[] {
	const tokens: Token[] = []
	let tailStart = 0
	let nameBrackets = 0

	const endTail = (at: number) => {
		const last = tokens.at(-1)
		if (last) last.tail = text.slice(tailStart, at)
	}

	for (const match of text.matchAll(TOKEN_RE)) {
		const groups = match.groups ?? {}
		if (groups.name) {
			nameBrackets++
			continue
		}
		if (groups.close && nameBrackets > 0) {
			nameBrackets--
			continue
		}
		endTail(match.index)
		tailStart = match.index + match[0].length
		const kind = (['open', 'close', 'after', 'with', 'other'] as const).find(name => groups[name] !== undefined)!
		tokens.push({ kind, banned: groups.banned !== undefined, tail: '' })
	}
	endTail(text.length)
	return tokens
}

function negate(condition: Condition): Condition {
	switch (condition.kind) {
		case 'other':
			return condition
		case 'all':
			return { kind: 'any', parts: condition.parts.map(negate) }
		case 'any':
			return { kind: 'all', parts: condition.parts.map(negate) }
		default:
			return { ...condition, banned: !condition.banned }
	}
}

/** Reads conditions up to the bracket that closes them and leaves that bracket to the caller. "a" binds more tightly than "nebo". */
function parseConditions(tokens: Token[], nested: boolean): Condition {
	const alternatives: Condition[][] = [[]]

	while (tokens.length > 0) {
		if (nested && tokens[0].kind === 'close') break
		const token = tokens.shift()!
		let tail = token.tail

		if (token.kind === 'open') {
			const inner = parseConditions(tokens, true)
			alternatives.at(-1)!.push(token.banned ? negate(inner) : inner)
			tail = tokens.shift()?.tail ?? ''
		} else if (token.kind === 'other') {
			alternatives.at(-1)!.push({ kind: 'other' })
		} else if (token.kind !== 'close') {
			const codes = extractConditionCodes(token.tail)
			alternatives.at(-1)!.push(codes.length > 0 ? { kind: token.kind, banned: token.banned, codes } : { kind: 'other' })
		}

		if (/\bnebo\s*$/i.test(tail)) alternatives.push([])
	}

	return { kind: 'any', parts: alternatives.filter(parts => parts.length > 0).map(parts => ({ kind: 'all', parts })) }
}

/** An empty list means that nothing is certainly required. */
function requiredGroups(condition: Condition): string[][] {
	switch (condition.kind) {
		case 'all':
			return condition.parts.flatMap(requiredGroups)
		case 'any': {
			if (condition.parts.length === 0) return []
			// "(A and B) or C" is the same as "(A or C) and (B or C)".
			let groups: string[][] = [[]]
			for (const part of condition.parts) {
				const own = requiredGroups(part)
				if (own.length * groups.length > MAX_GROUPS) return []
				groups = groups.flatMap(group => own.map(codes => [...new Set([...group, ...codes])]))
			}
			return groups
		}
		case 'after':
			return condition.banned ? [] : [condition.codes]
		default:
			return []
	}
}

function collectCodes(condition: Condition, kind: 'after' | 'with', banned: boolean): string[] {
	if (condition.kind === 'all' || condition.kind === 'any') return condition.parts.flatMap(part => collectCodes(part, kind, banned))
	return condition.kind === kind && condition.banned === banned ? condition.codes : []
}

export function parsePrerequisites(prerequisites: string | null, recommendedProgrammes: string | null): ParsedPrerequisites {
	const tokens = tokenize(prerequisites ?? '')
	const readable = tokens.filter(token => token.kind === 'open').length <= MAX_BRACKETS
	const condition = parseConditions(readable ? tokens : [], false)
	const groups = [...new Map(requiredGroups(condition).map(group => [[...group].sort().join(), group])).values()]

	const listOrNull = (codes: string[]) => (codes.length > 0 ? [...new Set(codes)] : null)

	return {
		blocked_by_course_idents: listOrNull(collectCodes(condition, 'after', false)),
		excluded_after_course_idents: listOrNull(collectCodes(condition, 'after', true)),
		concurrent_exclusion_idents: listOrNull(collectCodes(condition, 'with', true)),
		recommended_before_course_idents: listOrNull(extractCodes(recommendedProgrammes ?? '')),
		required_course_groups: groups.length > 0 ? groups : null
	}
}

/** The parsed condition as the JSON columns of a course row. */
export function prerequisiteColumns(prerequisites: string | null, recommendedProgrammes: string | null): Record<keyof ParsedPrerequisites, string | null> {
	const parsed = parsePrerequisites(prerequisites, recommendedProgrammes)
	const toJson = (value: string[] | string[][] | null) => (value ? JSON.stringify(value) : null)
	return {
		blocked_by_course_idents: toJson(parsed.blocked_by_course_idents),
		excluded_after_course_idents: toJson(parsed.excluded_after_course_idents),
		concurrent_exclusion_idents: toJson(parsed.concurrent_exclusion_idents),
		recommended_before_course_idents: toJson(parsed.recommended_before_course_idents),
		required_course_groups: toJson(parsed.required_course_groups)
	}
}
