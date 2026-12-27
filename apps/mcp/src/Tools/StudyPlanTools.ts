import type { InSISStudyPlanCourseCategory, InSISStudyPlanCourseGroup, MCPStudyPlan, MCPStudyPlanCourse } from '@kreditozrouti/types'
import type { Catalogue } from '@mcp/Catalogue/Catalogue'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { LEVEL_NORM, priorityOf } from '@kreditozrouti/core/domain'
import { InSISStudyPlanCourseCategoryValues } from '@kreditozrouti/types'
import { insisUrl } from '@mcp/Answers/CourseAnswer'
import { shortSemester } from '@mcp/Answers/Semester'
import { fold, parseFaculty } from '@mcp/Courses/CourseSearch'
import { defineTool, registerTool, ToolError } from '@mcp/tools'

const CATEGORY_WORDS: Record<InSISStudyPlanCourseCategory, string> = {
	compulsory: 'compulsory',
	elective: 'elective',
	language: 'language',
	state_exam: 'state exam',
	prohibited: 'not allowed in this plan',
	beyond_scope: 'beyond the plan (extra courses)',
	exchange_program: 'exchange program',
	physical_education: 'physical education'
}

const GROUP_WORDS: Record<InSISStudyPlanCourseGroup, string> = {
	field_specific_bachelor: 'of the program',
	field_specific_master: 'of the program',
	faculty_specific: 'of the faculty',
	minor_specialization: 'of the minor specialization',
	university_wide: 'of the whole university'
}

/** Courses of one section that are listed; university-wide sections hold hundreds. */
const LISTED = 100

/** Plan as people tell it apart: by code, name, level and the students it is for. */
export function describePlan(plan: MCPStudyPlan) {
	return {
		id: plan.id,
		ident: plan.ident,
		title: plan.title,
		faculty_id: plan.faculty_id,
		level: plan.level,
		mode_of_study: plan.mode_of_study,
		for_students_who_started: plan.semester && plan.year != null ? shortSemester({ semester: plan.semester, year: plan.year }) : null
	}
}

function describeEntry({ course_ident, title_cs, title_en, ects, taught_in }: MCPStudyPlanCourse): string {
	const titles = [...new Set([title_cs, title_en].filter(Boolean))].join(' / ')
	const semesters = [...new Set(taught_in.map(period => period.semester))].sort().reverse().join(' and ')
	return `${course_ident} ${titles} | ${ects ?? 'unknown'} ECTS | ${semesters || 'semester unknown'}`
}

export default class StudyPlanTools {
	private static readonly listTool = defineTool({
		name: 'vse_list_study_plans',
		title: 'Find study plan',
		description:
			'Find a study plan (studijní plán) of a VŠE program and its id for vse_get_study_plan and vse_search_courses. A student follows the plan of the semester they STARTED in, so ask for that. Names and levels are in Czech, as in InSIS. A program with specializations has one more plan for each of them.',
		runsSolver: false,
		schema: {
			query: z
				.string()
				.max(200)
				.optional()
				.describe('Program code such as "B-AIN", or words from its Czech name; "bakalářský" or "magisterský" narrow the level'),
			faculty_id: z.string().optional().describe('Faculty: FFU, FMV, FPH, FIS, NF or FMJH'),
			started_in: z.number().int().optional().describe('First calendar year of the academic year the student started in: 2025 means 2025/2026'),
			limit: z.number().int().min(1).max(100).default(20).describe('Plans in one answer, 1 to 100'),
			offset: z.number().int().min(0).default(0).describe('Plans to skip; use next_offset of the previous answer')
		},
		handler: async (input, catalogue) => {
			const faculty = input.faculty_id === undefined ? undefined : await parseFaculty(catalogue, input.faculty_id)
			const words = fold(input.query ?? '')
				.split(/\s+/)
				.filter(Boolean)
			const plans = await catalogue.studyPlans()
			const matching = plans.filter(plan => {
				const text = fold([plan.ident, plan.title, plan.level, LEVEL_NORM[plan.level ?? ''], plan.mode_of_study].filter(Boolean).join(' '))
				return (
					(faculty === undefined || plan.faculty_id === faculty) &&
					(input.started_in === undefined || plan.year === input.started_in) &&
					words.every(word => text.includes(word))
				)
			})
			const page = matching.slice(input.offset, input.offset + input.limit)
			const years = [...new Set(plans.flatMap(plan => plan.year ?? []))].sort()
			return {
				notes:
					matching.length === 0
						? [
								`Nothing found. Our data has plans for students who started in ${years.join(', ')}, with Czech names. Try one word of the name or the program code.`
							]
						: [],
				total: matching.length,
				returned: page.length,
				next_offset: input.offset + page.length < matching.length && page.length > 0 ? input.offset + page.length : null,
				study_plans: page.map(describePlan)
			}
		}
	})

	private static readonly getTool = defineTool({
		name: 'vse_get_study_plan',
		title: 'Get study plan',
		description:
			'Courses of one study plan by their role: compulsory, elective, language and so on. Answers "what do I have to take in my program". It does not know what the student has completed, how many electives are required, or the recommended semester: send them to the plan in InSIS (insis_url) for that.',
		runsSolver: false,
		schema: {
			id: z.union([z.number().int(), z.string().trim().min(1).max(40)]).describe('Id from vse_list_study_plans, or a program code such as "B-AIN"'),
			category: z
				.enum(InSISStudyPlanCourseCategoryValues)
				.optional()
				.describe('Only this role, with the university-wide courses that are otherwise only counted')
		},
		handler: async ({ id, category }, catalogue) => {
			const plan = await catalogue.studyPlan(await StudyPlanTools.findId(catalogue, id))
			if (!plan) throw new ToolError(`No study plan with id ${id}. Find it with vse_list_study_plans.`)

			const sections = new Map<number, MCPStudyPlanCourse[]>()
			for (const course of plan.courses) {
				if (category && course.category !== category) continue
				const key = priorityOf(course.group, course.category)
				sections.set(key, [...(sections.get(key) ?? []), course])
			}
			return {
				...describePlan(plan),
				length: plan.study_length,
				insis_url: insisUrl(plan.url),
				format: 'code, Czech name / English name | credits | semesters it is taught in according to our data',
				notes: plan.courses.length === 0 ? ['Our data lists no courses for this plan. Look at it in InSIS.'] : [],
				sections: [...sections]
					.sort(([a], [b]) => a - b)
					.map(([, courses]) => {
						const { group, category: role } = courses[0]!
						const known = courses.filter(course => course.taught_in.length > 0)
						const unknown = courses.filter(course => course.taught_in.length === 0).map(course => course.course_ident)
						const isCounted = group === 'university_wide' && !category
						return {
							section: `${CATEGORY_WORDS[role]}, ${GROUP_WORDS[group]}`,
							category: role,
							count: courses.length,
							...(isCounted
								? { courses: `Only counted here. Search them with vse_search_courses, study_plan_id ${plan.id} and category "${role}".` }
								: {
										courses: known.slice(0, LISTED).map(describeEntry),
										...(known.length > LISTED && {
											more: `${known.length - LISTED} more: use vse_search_courses with study_plan_id ${plan.id} and category "${role}".`
										}),
										...(unknown.length > 0 && { in_plan_but_not_in_course_data: unknown.slice(0, LISTED).join(', ') })
									})
						}
					})
			}
		}
	})

	/**
	 * Id for a program code. A program has a plan for every starting semester, sometimes under a slightly other code
	 * (B-AIN and B-AIN1), so all plans of the same name count and the student has to say when they started.
	 */
	private static async findId(catalogue: Catalogue, ref: number | string): Promise<number> {
		if (typeof ref === 'number') return ref
		if (/^\d+$/.test(ref)) return Number(ref)
		const plans = await catalogue.studyPlans()
		const named = plans.filter(plan => fold(plan.ident ?? '') === fold(ref))
		const [first] = named
		if (!first) throw new ToolError(`No study plan with the code "${ref}". Find it with vse_list_study_plans.`)
		const isSameProgram = (plan: MCPStudyPlan) =>
			plan.title === first.title && plan.level === first.level && plan.faculty_id === first.faculty_id && plan.mode_of_study === first.mode_of_study
		const choices = plans.filter(plan => named.includes(plan) || isSameProgram(plan)).map(describePlan)
		if (choices.length === 1) return first.id
		const list = choices.map(plan => `id ${plan.id} (${plan.ident}, started in ${plan.for_students_who_started}, ${plan.mode_of_study})`)
		throw new ToolError(`"${ref}" has a plan for each starting semester. Ask the student when they started and use the id: ${list.join(', ')}.`)
	}

	static register(server: McpServer, catalogue: Catalogue): void {
		registerTool(server, catalogue, StudyPlanTools.listTool)
		registerTool(server, catalogue, StudyPlanTools.getTool)
	}
}
