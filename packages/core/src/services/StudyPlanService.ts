import type { Database, MCPStudyPlan, MCPStudyPlanCourse, MCPStudyPlanDetail, StudyPlan } from '@kreditozrouti/types'
import type { Kysely } from 'kysely'

function toPlan(row: StudyPlan): MCPStudyPlan {
	return {
		id: row.id,
		url: row.url,
		faculty_id: row.faculty_id ?? null,
		ident: row.ident ?? null,
		title: row.title ?? null,
		level: row.level ?? null,
		mode_of_study: row.mode_of_study ?? null,
		study_length: row.study_length ?? null,
		year: row.year ?? null,
		semester: row.semester ?? null
	}
}

/** Reads study plans and the courses they list for the MCP server. */
export default class StudyPlanService {
	/** All study plans, the ones for the newest students first. */
	static async list(db: Kysely<Database>): Promise<MCPStudyPlan[]> {
		const rows = await db
			.selectFrom('insis_study_plans')
			.selectAll()
			.orderBy('year', 'desc')
			.orderBy('semester', 'desc')
			.orderBy('faculty_id', 'asc')
			.orderBy('ident', 'asc')
			.execute()
		return rows.map(toPlan)
	}

	static async getById(db: Kysely<Database>, id: number): Promise<MCPStudyPlanDetail | null> {
		const row = await db.selectFrom('insis_study_plans').selectAll().where('id', '=', id).executeTakeFirst()
		if (!row) return null

		// Every code of the plan is here; the table with links to courses leaves out the codes without a course.
		const entries = await db
			.selectFrom('insis_study_plans_course_idents')
			.select(['course_ident', 'group', 'category'])
			.where('study_plan_id', '=', id)
			.orderBy('course_ident', 'asc')
			.execute()
		const courses = await db
			.selectFrom('insis_courses as c')
			.innerJoin('insis_study_plans_course_idents as i', 'i.course_ident', 'c.ident')
			.select(['c.ident', 'c.title', 'c.title_cs', 'c.title_en', 'c.ects', 'c.semester', 'c.year'])
			.where('i.study_plan_id', '=', id)
			.orderBy('c.id', 'desc')
			.execute()

		const byIdent = new Map<string, typeof courses>()
		for (const course of courses) byIdent.set(course.ident, [...(byIdent.get(course.ident) ?? []), course])

		return {
			...toPlan(row),
			courses: entries.map(({ course_ident, group, category }): MCPStudyPlanCourse => {
				const rows = byIdent.get(course_ident) ?? []
				const [newest] = rows
				return {
					course_ident,
					group,
					category,
					title_cs: newest?.title_cs ?? newest?.title ?? null,
					title_en: newest?.title_en ?? null,
					ects: newest?.ects ?? null,
					taught_in: rows.flatMap(({ semester, year }) => (semester && year != null ? [{ semester, year }] : []))
				}
			})
		}
	}
}
