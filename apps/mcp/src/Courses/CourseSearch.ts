import type { AcademicSemester, Day, InSISStudyPlanCourseCategory, MCPStudyPlanDetail, TimeSelection } from '@kreditozrouti/types'
import type { Catalogue, CourseKey, CourseMatch } from '@mcp/Catalogue/Catalogue'
import { COMPLETION_NOT_STATED, LANGUAGE_NORM } from '@kreditozrouti/core/domain'
import { DayValues } from '@kreditozrouti/types'
import { shortSemester } from '@mcp/Answers/Semester'
import { normalizeCode } from '@mcp/Courses/CourseRefs'
import { ToolError } from '@mcp/tools'

/** Highest credit value of a course; credits are whole numbers at VSE. */
const MAX_ECTS = 60

const END_OF_DAY = 24 * 60

/** Search after the parameters were checked. `periods` always names at least one semester. */
export interface CourseQuestion {
	query?: string
	periods: AcademicSemester[]
	faculty_id?: string
	language?: string
	level?: string
	completion?: string
	ects_min?: number
	ects_max?: number
	day?: Day
	time_from?: number
	time_to?: number
	plan?: MCPStudyPlanDetail
	category?: InSISStudyPlanCourseCategory
}

const LANGUAGE_CODES: Record<string, string> = {
	CS: 'czech',
	CZ: 'czech',
	EN: 'english',
	DE: 'german',
	ES: 'spanish',
	FR: 'french',
	RU: 'russian',
	IT: 'italian',
	ZH: 'chinese',
	SV: 'swedish',
	PT: 'portuguese'
}

/** Lower case without diacritics, the way MySQL compares the stored texts. */
export function fold(text: string): string {
	return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Language value of the search for a code (`EN`, `en-US`), an English name or a Czech name. */
export function parseLanguage(input: string): string {
	const names = Object.values(LANGUAGE_NORM)
	const wanted = fold(input.trim())
	const fromCode = LANGUAGE_CODES[wanted.replace(/[-_].*$/, '').toUpperCase()]
	const czech = Object.entries(LANGUAGE_NORM).find(([name]) => fold(name) === wanted)
	const found = fromCode ?? czech?.[1] ?? names.find(name => name === wanted)
	if (!found) throw new ToolError(`Unknown language "${input}". Use one of: ${names.join(', ')}.`)
	return found
}

/** Faculty code for a code in any case or a part of the faculty name that fits only one. */
export async function parseFaculty(catalogue: Catalogue, input: string): Promise<string> {
	const faculties = await catalogue.faculties()
	const wanted = fold(input.trim())
	const exact = faculties.find(({ id }) => fold(id) === wanted)
	if (exact) return exact.id
	const named = faculties.filter(({ title }) => title && fold(title).includes(wanted))
	if (named.length === 1) return named[0]!.id
	throw new ToolError(`Unknown faculty "${input}". Use one of: ${faculties.map(({ id, title }) => (title ? `${id} (${title})` : id)).join(', ')}.`)
}

/** Times the search has to overlap, or undefined when neither a day nor a time was asked for. */
export function wantedTimes({ day, time_from, time_to }: CourseQuestion): TimeSelection[] | undefined {
	if (!day && time_from === undefined && time_to === undefined) return undefined
	return (day ? [day] : DayValues).map(each => ({ day: each, time_from: time_from ?? 0, time_to: time_to ?? END_OF_DAY }))
}

function toMatch(question: CourseQuestion): CourseMatch {
	const match: CourseMatch = {
		semesters: [...new Set(question.periods.map(period => period.semester))],
		years: [...new Set(question.periods.map(period => period.year))]
	}
	if (question.faculty_id) match.faculty_ids = [question.faculty_id]
	if (question.language) match.languages = [question.language]
	if (question.level) match.levels = [question.level]
	if (question.completion) match.mode_of_completions = [question.completion]
	if (question.plan) match.study_plan_ids = [question.plan.id]
	if (question.category) match.categories = [question.category]
	const times = wantedTimes(question)
	if (times) match.include_times = times
	if (question.ects_min !== undefined || question.ects_max !== undefined) {
		const from = Math.ceil(question.ects_min ?? 0)
		const to = Math.min(MAX_ECTS, Math.floor(question.ects_max ?? MAX_ECTS))
		if (from > to) throw new ToolError(`ects_min (${question.ects_min}) must not be higher than ects_max (${question.ects_max}).`)
		match.ects = Array.from({ length: to - from + 1 }, (_, i) => from + i)
	}
	return match
}

const COURSE_CODE = /\b\d{1,2}[a-z]{1,4}[\s-]?\d{3}(?:_\d)?\b/gi

/** The codes of a query that names nothing else, such as "4EK 201 a 4DM205"; null for any other text. */
export function parseCodes(query: string): string[] | null {
	const codes = query.match(COURSE_CODE)
	const rest = query.replace(COURSE_CODE, ' ').replace(/[\s,;+&]|\b(?:a|and|vs)\b/gi, '')
	return codes && rest === '' ? [...new Set(codes.map(normalizeCode))] : null
}

/** How well a title answers the text: lower is better. */
function titleRank(key: CourseKey, text: string): number {
	const wanted = fold(text)
	const words = wanted.split(/\s+/)
	const ranks = [key.title_cs, key.title_en].map(title => {
		const folded = fold(title ?? '')
		if (folded === wanted) return 0
		if (folded.startsWith(wanted)) return /^[\p{L}\d]/u.test(folded.slice(wanted.length)) ? 2 : 1
		const starts = folded.split(/[^\p{L}\d]+/u)
		return words.every(word => starts.some(start => start.startsWith(word))) ? 3 : 4
	})
	return Math.min(...ranks)
}

/** Puts courses whose title begins with the text first, and shorter titles before longer ones among equals. */
export function rankByTitle(keys: readonly CourseKey[], text: string): number[] {
	return keys
		.map(key => ({ key, rank: titleRank(key, text), length: (key.title_cs ?? key.title_en ?? '').length }))
		.sort((a, b) => a.rank - b.rank || a.length - b.length || a.key.ident.localeCompare(b.key.ident))
		.map(({ key }) => key.id)
}

/** Ids of all courses that answer the question, best first. */
export async function searchCourses(catalogue: Catalogue, question: CourseQuestion): Promise<number[]> {
	const match = toMatch(question)
	const query = question.query?.trim()
	if (!query) return catalogue.findCourseIds(match)
	if (!/[\p{L}\d]/u.test(query)) throw new ToolError('The query has no letters or digits to search for. Use words from the course title, or a course code.')

	const codes = parseCodes(query)
	if (codes) return catalogue.findCourseIds({ ...match, idents: codes })

	const inTitle = await catalogue.findCourseIds({ ...match, title: query })
	const ranked = rankByTitle(await catalogue.keysByIds(inTitle), query)
	// Without two letters in a row the shared search drops the text filter and would return the whole catalogue.
	const inTexts = /[\p{L}\d]{2}/u.test(query) ? await catalogue.findCourseIds({ ...match, search: query }) : []
	return [...new Set([...ranked, ...inTexts])]
}

interface FieldThatCanLack {
	parameters: (keyof CourseQuestion)[]
	isMissing: (key: CourseKey) => boolean
	reason: string
	/** What shows these courses, when leaving out the filter is not the best way. */
	advice?: string
}

/** Filters that never match a course whose field is empty in our data, although the course may well be what was asked for. */
const FIELDS_THAT_CAN_LACK: FieldThatCanLack[] = [
	{
		parameters: ['completion'],
		isMissing: key => key.mode_of_completion === null,
		reason: 'our data does not say how they are completed',
		advice: 'with completion "not_stated"'
	},
	{ parameters: ['faculty_id'], isMissing: key => key.faculty_id === null, reason: 'they have no faculty in our data' },
	{
		parameters: ['day', 'time_from', 'time_to'],
		isMissing: key => !key.has_times,
		reason: 'our data has no times for them, which does not mean that they have no classes'
	},
	{ parameters: ['level'], isMissing: key => !key.level, reason: 'our data does not say for which level of study they are' },
	{ parameters: ['ects_min', 'ects_max'], isMissing: key => key.ects === null, reason: 'our data does not say how many credits they have' },
	{ parameters: ['language'], isMissing: key => !key.languages, reason: 'our data does not say in which language they are taught' }
]

/** Sentences about courses the filters may have hidden, so an answer is not taken for everything there is. */
export async function describeLeftOut(catalogue: Catalogue, question: CourseQuestion, found: number): Promise<string[]> {
	const usedParameters = (fields: readonly FieldThatCanLack[]) => fields.flatMap(field => field.parameters.filter(name => question[name] !== undefined))
	const used = FIELDS_THAT_CAN_LACK.filter(field => usedParameters([field]).length > 0 && question[field.parameters[0]!] !== COMPLETION_NOT_STATED)
	const search = (kept?: FieldThatCanLack) => {
		const dropped = usedParameters(used.filter(field => field !== kept))
		return searchCourses(catalogue, { ...question, ...Object.fromEntries(dropped.map(name => [name, undefined])) })
	}

	// A course is hidden only by the fields it lacks when it matches each of the other filters.
	const incomplete = (used.length > 0 ? await catalogue.keysByIds(await search()) : [])
		.map(key => ({ id: key.id, lacks: used.filter(field => field.isMissing(key)) }))
		.filter(({ lacks }) => lacks.length > 0)
	const matches = new Map<FieldThatCanLack, Set<number>>()
	if (incomplete.length > 0 && used.length > 1) for (const field of used) matches.set(field, new Set(await search(field)))
	const hidden = incomplete.filter(({ id, lacks }) => used.every(field => lacks.includes(field) || matches.get(field)!.has(id)))

	const notes: string[] = []
	for (const field of used) {
		const count = hidden.filter(({ lacks }) => lacks.length === 1 && lacks[0] === field).length
		if (count === 0) continue
		const { reason, advice = `without ${usedParameters([field]).join(' and ')}` } = field
		notes.push(`${count} more matching courses are left out, because ${reason}. Search ${advice} to see them.`)
	}
	const lackingMore = hidden.filter(({ lacks }) => lacks.length > 1)
	if (lackingMore.length > 0) {
		const parameters = usedParameters(used.filter(field => lackingMore.some(({ lacks }) => lacks.includes(field))))
		notes.push(
			`${lackingMore.length} more matching courses are left out, because our data lacks at least two of the filtered fields for them. Search without ${parameters.join(' and ')} to see them.`
		)
	}
	if (found === 0 && notes.length === 0) notes.push(await explainNothing(catalogue, question))
	return notes
}

async function explainNothing(catalogue: Catalogue, question: CourseQuestion): Promise<string> {
	const stored = await catalogue.semesters()
	const asked = question.periods.map(shortSemester)
	if (!stored.some(period => asked.includes(shortSemester(period)))) {
		return `Our data has no courses at all for ${asked.join(' and ')}. It has: ${stored.map(shortSemester).join(', ')}.`
	}
	const others = stored.filter(period => !asked.includes(shortSemester(period))).slice(0, 4)
	for (const period of others) {
		const count = (await searchCourses(catalogue, { ...question, periods: [period] })).length
		if (count > 0) {
			return `Nothing found in ${asked.join(' and ')}, but ${shortSemester(period)} has matching courses (${count}): search with semester "${period.semester}" and academic_year ${period.year}.`
		}
	}
	return 'Nothing found. Check the spelling or the code, try fewer words, or leave out a filter. This does not prove that VŠE has no such course.'
}
