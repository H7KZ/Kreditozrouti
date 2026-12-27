import type { MCPCourse } from '@kreditozrouti/types'

function list(codes: readonly string[], joint: 'and' | 'or'): string {
	return codes.length > 1 ? `${codes.slice(0, -1).join(', ')} ${joint} ${codes.at(-1)}` : (codes[0] ?? '')
}

/** Enrolment conditions of a course as sentences. Empty when InSIS names no other course. */
export function describeConditions(course: MCPCourse): string[] {
	const sentences: string[] = []
	const required = course.blocked_by_course_idents ?? []
	if (required.length > 0) {
		if (course.blocked_by_mode === 'mixed') {
			sentences.push(
				`InSIS asks for ${list(required, 'or')} or other conditions in a combination that only its own text explains (conditions_text of vse_get_course).`
			)
		} else if (course.blocked_by_mode === 'any' && required.length > 1) {
			sentences.push(`At least one of ${list(required, 'or')} must be completed first.`)
		} else {
			sentences.push(`${list(required, 'and')} must be completed first.`)
		}
	}
	const after = course.excluded_after_course_idents ?? []
	if (after.length > 0) sentences.push(`Cannot be taken after completing ${list(after, 'or')}.`)
	const alongside = course.concurrent_exclusion_idents ?? []
	if (alongside.length > 0) sentences.push(`Cannot be taken in the same semester as ${list(alongside, 'or')}.`)
	const recommended = course.recommended_before_course_idents ?? []
	if (recommended.length > 0) sentences.push(`InSIS recommends completing ${list(recommended, 'and')} first.`)
	return sentences
}

/** Conditions that one course of a planned timetable breaks for another, whatever their times are. */
export function describeBrokenConditions(courses: readonly MCPCourse[]): string[] {
	const planned = new Set(courses.map(course => course.ident))
	const notes = new Set<string>()
	for (const course of courses) {
		const among = (codes: readonly string[] | null) => (codes ?? []).filter(code => code !== course.ident && planned.has(code))
		for (const other of among(course.concurrent_exclusion_idents)) {
			const [first, second] = [course.ident, other].sort()
			notes.add(`InSIS does not allow ${first} and ${second} in the same semester, whatever their times.`)
		}
		for (const other of among(course.blocked_by_course_idents)) {
			notes.add(`${course.ident} names ${other} as a course to complete first; taking both in the same semester does not meet that.`)
		}
	}
	return [...notes]
}

/** Puts broken conditions before an answer about times, because a "yes" to the times would be read as the whole answer. */
export function withConditions(broken: readonly string[], timesAnswer: string): string {
	return broken.length > 0 ? `${broken.join(' ')} By their times alone: ${timesAnswer}` : timesAnswer
}
