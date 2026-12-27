import type { AcademicSemester, CoursesFilter, Database, MCPCourse, MCPFaculty, MCPStudyPlan, MCPStudyPlanDetail } from '@kreditozrouti/types'
import type { Kysely } from 'kysely'
import { CourseQueryService } from '@kreditozrouti/core/course-search'
import CourseService from '@kreditozrouti/core/services/CourseService'
import FacultyService from '@kreditozrouti/core/services/FacultyService'
import StudyPlanService from '@kreditozrouti/core/services/StudyPlanService'

/** Search fields shared with the web app, without the student ratings: their terms do not allow passing them on. */
export type CourseMatch = Partial<Omit<CoursesFilter, 'studolog_min_score' | 'studolog_difficulties' | 'sort_by' | 'sort_dir' | 'limit' | 'offset'>>

/** What is needed to tell two courses apart before loading them. */
export interface CourseKey {
	id: number
	ident: string
	title_cs: string | null
	title_en: string | null
	faculty_id: string | null
	level: string | null
	mode_of_completion: string | null
	languages: string | null
	ects: number | null
	period: AcademicSemester | null
	has_classes: boolean
	/** Whether any class has a published time; InSIS also lists classes without one. */
	has_times: boolean
}

/** Everything the server reads. Tools depend on this and not on the database, so they can be tried without one. */
export interface Catalogue {
	/** Ids of all matching courses: by relevance when `search` is set, otherwise by course code. */
	findCourseIds(match: CourseMatch): Promise<number[]>
	keysByIds(ids: readonly number[]): Promise<CourseKey[]>
	keysByCodes(codes: readonly string[]): Promise<CourseKey[]>
	/** Courses in the order of `ids`; unknown ids are left out. */
	courses(ids: readonly number[]): Promise<MCPCourse[]>
	/** Semesters that have courses, newest first. */
	semesters(): Promise<AcademicSemester[]>
	faculties(): Promise<MCPFaculty[]>
	studyPlans(): Promise<MCPStudyPlan[]>
	studyPlan(id: number): Promise<MCPStudyPlanDetail | null>
}

/** More than the catalogue of all stored semesters, so a list of ids is never cut. */
const ALL = 1_000_000

function inOrder<T extends { id: number }>(ids: readonly number[], rows: readonly T[]): T[] {
	const byId = new Map(rows.map(row => [row.id, row]))
	return ids.flatMap(id => byId.get(id) ?? [])
}

export class DatabaseCatalogue implements Catalogue {
	constructor(private readonly db: Kysely<Database>) {}

	findCourseIds(match: CourseMatch): Promise<number[]> {
		return CourseQueryService.fetchPaginatedCourseIds(this.db, match, ALL, 0)
	}

	async keysByIds(ids: readonly number[]): Promise<CourseKey[]> {
		return ids.length > 0 ? inOrder(ids, await this.keys('c.id', ids)) : []
	}

	async keysByCodes(codes: readonly string[]): Promise<CourseKey[]> {
		return codes.length > 0 ? this.keys('c.ident', codes) : []
	}

	async courses(ids: readonly number[]): Promise<MCPCourse[]> {
		const { courses } = await CourseService.getWithRelations(this.db, { ids: [...ids] }, Math.max(1, ids.length), 0)
		return inOrder(ids, courses)
	}

	async semesters(): Promise<AcademicSemester[]> {
		const rows = await this.db.selectFrom('insis_courses').select(['semester', 'year']).distinct().execute()
		return rows
			.flatMap(({ semester, year }) => (semester && year != null ? [{ semester, year }] : []))
			.sort((a, b) => b.year - a.year || a.semester.localeCompare(b.semester))
	}

	faculties(): Promise<MCPFaculty[]> {
		return FacultyService.list(this.db)
	}

	studyPlans(): Promise<MCPStudyPlan[]> {
		return StudyPlanService.list(this.db)
	}

	studyPlan(id: number): Promise<MCPStudyPlanDetail | null> {
		return StudyPlanService.getById(this.db, id)
	}

	private async keys(column: 'c.id' | 'c.ident', values: readonly (number | string)[]): Promise<CourseKey[]> {
		const rows = await this.db
			.selectFrom('insis_courses as c')
			.select([
				'c.id',
				'c.ident',
				'c.title',
				'c.title_cs',
				'c.title_en',
				'c.faculty_id',
				'c.level',
				'c.mode_of_completion',
				'c.languages',
				'c.ects',
				'c.semester',
				'c.year'
			])
			.select(eb => eb.exists(eb.selectFrom('insis_courses_units as u').select('u.id').whereRef('u.course_id', '=', 'c.id')).as('has_classes'))
			.select(eb =>
				eb
					.exists(
						eb
							.selectFrom('insis_courses_units as u')
							.innerJoin('insis_courses_units_slots as s', 's.unit_id', 'u.id')
							.select('s.id')
							.whereRef('u.course_id', '=', 'c.id')
							.where('s.time_from', 'is not', null)
							.where(slot => slot.or([slot('s.day', 'is not', null), slot('s.date', 'is not', null)]))
					)
					.as('has_times')
			)
			.where(column, 'in', values as number[] & string[])
			.execute()
		return rows.map(({ title, semester, year, ...row }) => ({
			...row,
			title_cs: row.title_cs ?? title,
			period: semester && year != null ? { semester, year } : null,
			has_classes: Boolean(row.has_classes),
			has_times: Boolean(row.has_times)
		}))
	}
}
