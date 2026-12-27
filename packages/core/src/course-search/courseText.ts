import type { CourseTable, Database } from '@kreditozrouti/types'
import type { Expression, ExpressionBuilder, Kysely, SqlBool } from 'kysely'
import { sql } from 'kysely'

/** Every word costs a look into each course, so their number decides how long a search takes. */
const MAX_WORDS = 10

/** The full-text index holds no shorter words (`innodb_ft_min_token_size`). */
const MIN_INDEXED_LENGTH = 3

/** The columns of the index `ft_full`, in its order. */
const TEXTS = sql.raw('c1.title_cs, c1.title_en, c1.aims_of_the_course, c1.learning_outcomes, c1.course_contents')

/** Makes `%`, `_` and `\\` of a typed text match themselves. */
export function escapeLike(text: string): string {
	return text.replace(/[\\%_]/g, String.raw`\$&`)
}

/** A text that is a course code written with spaces or dashes, like `4 IT 101` or `4IT-101`, without them. */
function asCourseCode(text: string): string | null {
	const compact = text.replace(/[\s-]+/g, '')
	return /^\d{1,2}[a-z]{1,4}\d{1,3}$/i.test(compact) ? compact : null
}

/** Condition for courses with every word of the text in the name or the code, in any order. */
export function namedLike(text: string) {
	return <DB extends { c1: CourseTable }, TB extends keyof DB>(builder: ExpressionBuilder<DB, TB>): Expression<SqlBool> => {
		const eb = builder as unknown as ExpressionBuilder<{ c1: CourseTable }, 'c1'>
		const columns = ['c1.title', 'c1.title_cs', 'c1.title_en', 'c1.ident'] as const
		const words = [...new Set(text.trim().split(/\s+/))].slice(0, MAX_WORDS)
		const everyWord = eb.and(words.map(word => eb.or(columns.map(column => eb(column, 'like', `%${escapeLike(word)}%`)))))
		const code = asCourseCode(text)
		return code ? eb.or([everyWord, eb('c1.ident', 'like', `%${code}%`)]) : everyWord
	}
}

/**
 * Splits a text into a query of the full-text index that needs every word, each also as a beginning, and the words too
 * short for the index. Only letters and digits are taken over, because MySQL refuses the whole query over a sign it
 * cannot place.
 */
export function splitSearchedWords(text: string): { indexed: string; short: string[] } {
	const words = [...new Set(text.match(/[\p{L}\p{M}\p{N}]{2,}/gu) ?? [])].slice(0, MAX_WORDS)
	const isIndexed = (word: string) => [...word].length >= MIN_INDEXED_LENGTH
	return {
		indexed: words
			.filter(isIndexed)
			.map(word => `+${word}*`)
			.join(' '),
		short: words.filter(word => !isIndexed(word))
	}
}

/**
 * Ids of the courses with the text in the name, the code or the syllabus, the best first: the course of that code, names
 * in which a word begins like the searched one, then the syllabus by relevance, then the other names.
 *
 * Short words are read from the texts themselves, which takes about 10 microseconds a course. Ask once per request.
 */
export async function findCoursesByText(db: Kysely<Database>, text: string): Promise<number[]> {
	const { indexed, short } = splitSearchedWords(text)
	const relevance = sql<number>`MATCH(${TEXTS}) AGAINST(${indexed} IN BOOLEAN MODE)`
	const inTexts = [
		...(indexed ? [sql<SqlBool>`${relevance} > 0`] : []),
		// As whole words: "AI" as a part of a word is in a fifth of all courses.
		...short.map(word => sql<SqlBool>`CONCAT_WS(' ', ${TEXTS}) REGEXP ${String.raw`\b${word}\b`}`)
	]
	const words = [...(indexed.match(/[^+* ]+/g) ?? []), ...short.map(word => String.raw`${word}\b`)]
	const beginsInName = words.map(word => sql`CONCAT_WS(' ', c1.title, c1.title_cs, c1.title_en) REGEXP ${String.raw`\b${word}`}`)

	const rows = await db
		.selectFrom('insis_courses as c1')
		.select('c1.id')
		.where(eb => eb.or([namedLike(text)(eb), ...(inTexts.length > 0 ? [eb.and(inTexts)] : [])]))
		.orderBy(sql`c1.ident = ${asCourseCode(text) ?? text.trim()}`, 'desc')
		.$if(words.length > 0, query => query.orderBy(sql`${sql.join(beginsInName, sql` AND `)}`, 'desc'))
		.$if(inTexts.length > 0, query => query.orderBy(sql`${sql.join(inTexts, sql` AND `)}`, 'desc'))
		.$if(indexed !== '', query => query.orderBy(relevance, 'desc'))
		.orderBy('c1.ident')
		.orderBy('c1.id')
		.execute()
	return rows.map(row => row.id)
}
