import type { InSISStudyPlanCourseCategory, InSISStudyPlanCourseGroup, MCPStudyPlanDetail } from '@kreditozrouti/types'
import { describe, expect, it } from 'vitest'
import { connect } from '@mcp/Tests/support/connect'
import { course, MemoryCatalogue } from '@mcp/Tests/support/MemoryCatalogue'

const entry = (course_ident: string, category: InSISStudyPlanCourseCategory, group: InSISStudyPlanCourseGroup, isKnown = true) => ({
	course_ident,
	category,
	group,
	title_cs: isKnown ? 'Česky' : null,
	title_en: isKnown ? 'In English' : null,
	ects: isKnown ? 5 : null,
	taught_in: isKnown ? [{ semester: 'LS' as const, year: 2026 }] : []
})

const plan = (id: number, ident: string, year: number, title = 'Aplikovaná informatika'): MCPStudyPlanDetail => ({
	id,
	url: `https://insis.vse.cz/katalog/plany.pl?stud_plan=${id}`,
	faculty_id: 'FIS',
	ident,
	title,
	level: 'bakalářský',
	mode_of_study: 'prezenční',
	study_length: '3 roky',
	year,
	semester: 'ZS',
	courses: [
		entry('4EK201', 'elective', 'university_wide'),
		entry('4IT101', 'compulsory', 'field_specific_bachelor'),
		entry('4IT999', 'compulsory', 'field_specific_bachelor', false)
	]
})

const catalogue = new MemoryCatalogue(
	[course(1, '4EK201', 'A'), course(2, '4IT101', 'B'), course(3, '4DM205', 'C')],
	[plan(467, 'B-AIN', 2026), plan(513, 'B-AIN1', 2025), plan(600, 'B-MM', 2026, 'Multimédia')]
)

describe('study plans', () => {
	it('finds a plan by code or words without diacritics, and the start of the studies', async () => {
		const { ask } = await connect(catalogue)
		const ids = async (args: Record<string, unknown>) => (await ask('vse_list_study_plans', args)).study_plans.map((each: { id: number }) => each.id)
		expect(await ids({ query: 'aplikovana bakalarsky' })).toEqual([467, 513])
		expect(await ids({ query: 'b-ain', started_in: 2025 })).toEqual([513])
		expect(await ids({ query: 'medicina' })).toEqual([])
	})

	it('lists the courses by role, also the ones without data', async () => {
		const { ask } = await connect(catalogue)
		const answer = await ask('vse_get_study_plan', { id: 467 })
		expect(answer).toMatchObject({ for_students_who_started: 'ZS 2026/2027', insis_url: 'https://insis.vse.cz/katalog/plany.pl?stud_plan=467' })
		expect(answer.sections[0]).toMatchObject({
			category: 'compulsory',
			count: 2,
			courses: ['4IT101 Česky / In English | 5 ECTS | LS'],
			in_plan_but_not_in_course_data: '4IT999'
		})
		expect(answer.sections[1].courses).toContain('Only counted here')
		expect((await ask('vse_get_study_plan', { id: 467, category: 'elective' })).sections[0].courses[0]).toContain('4EK201')
	})

	it('asks when the student started, because the plan of another year has other courses', async () => {
		const { ask, refusal } = await connect(catalogue)
		const text = await refusal('vse_get_study_plan', { id: 'B-AIN' })
		expect(text).toContain('id 467 (B-AIN, started in ZS 2026/2027')
		expect(text).toContain('id 513 (B-AIN1, started in ZS 2025/2026')
		expect((await ask('vse_get_study_plan', { id: 'B-MM' })).id).toBe(600)
	})

	it('searches the courses of a plan and says their role', async () => {
		const { ask, refusal } = await connect(catalogue)
		const answer = await ask('vse_search_courses', { study_plan_id: 467, semester: 'LS', academic_year: 2026 })
		expect(answer.courses.map((each: { ident: string; role_in_plan: string }) => [each.ident, each.role_in_plan])).toEqual([
			['4EK201', 'elective'],
			['4IT101', 'compulsory']
		])
		expect(await refusal('vse_search_courses', { category: 'elective' })).toContain('needs study_plan_id')
		expect(await refusal('vse_search_courses', { study_plan_id: 1 })).toContain('vse_list_study_plans')
	})

	it('names only tools that exist in prompts, descriptions and instructions', async () => {
		const { client } = await connect(catalogue)
		const { tools } = await client.listTools()
		const prompts = await Promise.all([
			client.getPrompt({ name: 'build_schedule', arguments: {} }),
			client.getPrompt({ name: 'explore_plan', arguments: { faculty_id: 'FIS' } })
		])
		const named = new Set(JSON.stringify([prompts, tools, client.getInstructions()]).match(/vse_[a-z_]+/g))
		expect([...named].filter(name => !tools.some(tool => tool.name === name))).toEqual([])
	})
})
