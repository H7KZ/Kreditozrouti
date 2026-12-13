import type { InSISSemester, InSISStudyPlanCourseCategory, InSISStudyPlanCourseGroup } from '@kreditozrouti/types'

/** Study plan group by the first letter of an InSIS group code. */
export const GroupPrefixes: Record<string, InSISStudyPlanCourseGroup> = {
	f: 'faculty_specific',
	c: 'university_wide',
	o: 'field_specific_bachelor',
	h: 'field_specific_master',
	s: 'minor_specialization',
	e: 'field_specific_master'
}

/** Category rules tested in order against the group code without its first letter; the first match wins. */
export const CategoryRules: {
	test: (suffix: string) => boolean
	category: InSISStudyPlanCourseCategory
}[] = [
	{ test: suffix => suffix.includes('TVS'), category: 'physical_education' },
	{ test: suffix => suffix.includes('SZ'), category: 'state_exam' },
	{ test: suffix => suffix.includes('ZEXCN'), category: 'exchange_program' },
	{ test: suffix => suffix.includes('EXC'), category: 'prohibited' },
	{ test: suffix => suffix.includes('VOR'), category: 'beyond_scope' },
	{ test: suffix => /^J\d?/.test(suffix) || suffix === 'JV', category: 'language' },
	{ test: suffix => suffix === 'P' || suffix === 'BP', category: 'compulsory' },
	{ test: suffix => /V\d?$/.test(suffix) || ['VB', 'VM', 'VOL'].some(v => suffix.includes(v)), category: 'elective' }
]

/** Group of an InSIS group code; university-wide when the prefix is unknown. */
export function determineGroup(groupCode: string): InSISStudyPlanCourseGroup {
	if (!groupCode || groupCode.length === 0) return 'university_wide'
	const firstChar = groupCode[0]?.toLowerCase() ?? ''
	return GroupPrefixes[firstChar] ?? 'university_wide'
}

/** Category of an InSIS group code; elective when no rule matches. */
export function determineCategory(groupCode: string): InSISStudyPlanCourseCategory {
	if (!groupCode || groupCode.length < 2) return 'elective'
	const suffix = groupCode.slice(1).toUpperCase()
	for (const rule of CategoryRules) {
		if (rule.test(suffix)) return rule.category
	}
	return 'elective'
}

/** Group and category of an InSIS study plan group code, combining determineGroup and determineCategory. */
export function parseGroupCode(groupCode: string): { group: InSISStudyPlanCourseGroup; category: InSISStudyPlanCourseCategory } {
	return { group: determineGroup(groupCode), category: determineCategory(groupCode) }
}

/** Semester from an InSIS label that contains ZS or LS as a separate word. */
export function extractSemester(value: string | null): InSISSemester | null {
	if (!value) return null
	const v = value.toUpperCase()
	if (v.startsWith('ZS ') || v.includes(' ZS ') || v.endsWith(' ZS')) return 'ZS'
	if (v.startsWith('LS ') || v.includes(' LS ') || v.endsWith(' LS')) return 'LS'
	return null
}

/** First calendar year of an academic year written as `YYYY/YYYY` in an InSIS label. */
export function extractYear(value: string | null): number | null {
	if (!value) return null
	const yearMatch = /(\d{4}\/\d{4})/.exec(value)
	if (!yearMatch?.[1]) return null
	return parseInt(yearMatch[1].split('/')[0] ?? '0', 10)
}

/**
 * Parses a slot date. InSIS stores block-action dates as DD.MM.YYYY (e.g. "10.09.2025"), which
 * `new Date()` cannot parse, so a plain `new Date()` would drop those slots from exports.
 * ISO YYYY-MM-DD is accepted too. Returns null if unparseable.
 */
export function parseSlotDate(s: string): Date | null {
	const dmy = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s.trim())
	if (dmy) {
		const [, d, m, y] = dmy
		return new Date(Number(y), Number(m) - 1, Number(d))
	}
	const iso = new Date(s)
	return isNaN(iso.getTime()) ? null : iso
}
