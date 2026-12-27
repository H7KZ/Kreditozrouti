import type { ParsedPrerequisites } from '@kreditozrouti/core/domain'
import { parsePrerequisites, requiredCourseGroups } from '@kreditozrouti/core/domain'

type Column = Exclude<keyof ParsedPrerequisites, 'blocked_by_mode'> | 'required_course_groups'

/**
 * The conditions as the JSON columns of a course row. Answers are read from the text instead; the columns are kept current
 * for the release before that, in case it has to be put back.
 */
export function prerequisiteColumns(prerequisites: string | null, recommendedProgrammes: string | null): Record<Column, string | null> {
	const parsed = parsePrerequisites(prerequisites, recommendedProgrammes)
	const groups = requiredCourseGroups(prerequisites)
	const toJson = (value: string[] | string[][] | null) => (value ? JSON.stringify(value) : null)
	return {
		blocked_by_course_idents: toJson(parsed.blocked_by_course_idents),
		excluded_after_course_idents: toJson(parsed.excluded_after_course_idents),
		concurrent_exclusion_idents: toJson(parsed.concurrent_exclusion_idents),
		recommended_before_course_idents: toJson(parsed.recommended_before_course_idents),
		required_course_groups: toJson(groups.length > 0 ? groups : null)
	}
}
