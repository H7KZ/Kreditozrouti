import type { AcademicSemester, InSISSemester, MCPCourse } from '@kreditozrouti/types'
import type { Catalogue, CourseKey } from '@mcp/Catalogue/Catalogue'
import { z } from 'zod'
import { isSameSemester, requestedSemester, shortSemester } from '@mcp/Answers/Semester'
import { ToolError } from '@mcp/tools'

/** A course as people name it: by its code, or by the id from an earlier answer. */
export const courseRef = z.union([z.number().int(), z.string().trim().min(1).max(40)])

/** `4 ek-201` as InSIS writes it: `4EK201`. */
export function normalizeCode(text: string): string {
	return text.replace(/[\s-]+/g, '').toUpperCase()
}

/** Courses found for a list of references, and what to say about the ones that were not. */
export interface FoundCourses {
	courses: MCPCourse[]
	/** The one semester all the courses are from. */
	period: AcademicSemester
	notFound: string[]
	notes: string[]
}

function byNewest(a: CourseKey, b: CourseKey): number {
	return Number(b.has_classes) - Number(a.has_classes) || b.id - a.id
}

/**
 * Finds the courses. Codes are looked up in the asked semester, or in the semester of the ids named next to them.
 * Courses of two semesters are refused, because their times cannot be compared.
 */
export async function findCourses(
	catalogue: Catalogue,
	refs: readonly (number | string)[],
	input: { semester?: InSISSemester; academic_year?: number }
): Promise<FoundCourses> {
	const isId = (ref: number | string) => typeof ref === 'number' || /^\d+$/.test(ref)
	const ids = [...new Set(refs.filter(isId).map(Number))]
	const codes = [...new Set(refs.filter(ref => !isId(ref)).map(ref => normalizeCode(String(ref))))]

	const byId = await catalogue.keysByIds(ids)
	const isSemesterAsked = input.semester !== undefined || input.academic_year !== undefined
	const period = (isSemesterAsked ? null : byId[0]?.period) ?? requestedSemester(input)

	const candidates = await catalogue.keysByCodes(codes)
	const chosen = new Map(byId.map(key => [key.id, key]))
	const unknown = ids.filter(id => !chosen.has(id)).map(String)
	const elsewhere: string[] = []
	const notes: string[] = []

	for (const code of codes) {
		const ofCode = candidates.filter(key => key.ident.toUpperCase() === code)
		const [best, ...others] = ofCode.filter(key => isSameSemester(key.period, period)).sort(byNewest)
		if (best) {
			chosen.set(best.id, best)
			if (others.length > 0 && !others.some(other => chosen.has(other.id))) {
				notes.push(
					`InSIS lists ${code} more than once in this semester; id ${best.id} is used here, the others are ${others.map(other => other.id).join(', ')}.`
				)
			}
			continue
		}
		if (ofCode.length === 0) {
			unknown.push(code)
			continue
		}
		elsewhere.push(code)
		const semesters = [...new Set(ofCode.flatMap(key => (key.period ? [shortSemester(key.period)] : [])))]
		notes.push(`${code} is not in ${shortSemester(period)} in our data, only in ${semesters.join(', ')}. Ask for it there with semester and academic_year.`)
	}
	if (unknown.length > 0) {
		notes.push(`Not in our data: ${unknown.join(', ')}. Ids change between semesters: find the current one with vse_search_courses.`)
	}

	const keys = [...chosen.values()]
	if (keys.some(key => !isSameSemester(key.period, keys[0]!.period))) {
		const named = keys.map(key => `${key.ident} (${key.period ? shortSemester(key.period) : 'unknown semester'})`)
		throw new ToolError(
			`These courses are from different semesters: ${named.join(', ')}. Use courses of one semester; course codes are looked up in the semester parameter.`
		)
	}
	return { courses: await catalogue.courses(keys.map(key => key.id)), period: keys[0]?.period ?? period, notFound: [...unknown, ...elsewhere], notes }
}
