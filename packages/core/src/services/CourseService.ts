import type { ParsedPrerequisites } from '../domain/prerequisites.js'
import type { CourseWithRelations, Database, Day, MCPCourse, MCPCourseUnit, MCPCourseUnitSlot } from '@kreditozrouti/types'
import type { Kysely } from 'kysely'
import { CourseQueryService } from '../course-search/CourseQueryService.js'

/** Loads courses by id in the flat shape the optimizer and the MCP server work with. */
export default class CourseService {
	static async getWithRelations(
		db: Kysely<Database>,
		filter: { ids: number[] },
		limit: number,
		offset: number
	): Promise<{
		courses: MCPCourse[]
		total: number
	}> {
		// The shared filter reads an empty list as "no filter".
		if (filter.ids.length === 0) return { courses: [], total: 0 }
		const { courses, total } = await CourseQueryService.getCoursesWithRelations(db, { ids: filter.ids, sort_by: 'ident', sort_dir: 'asc' }, limit, offset)
		return { courses: courses.map(course => CourseService.toMCPCourse(course)), total }
	}

	private static toMCPCourse(course: CourseWithRelations): MCPCourse {
		// The shared query reads these from the text of the conditions; only the row typing is narrower.
		const conditions = course as unknown as ParsedPrerequisites
		return {
			id: course.id,
			url: course.url,
			last_scraped_at: course.last_scraped_at ? new Date(course.last_scraped_at).toISOString() : null,
			faculty_id: course.faculty_id ?? null,
			ident: course.ident,
			title: course.title ?? null,
			title_cs: course.title_cs ?? null,
			title_en: course.title_en ?? null,
			aims_of_the_course: course.aims_of_the_course ?? null,
			aims_of_the_course_en: course.aims_of_the_course_en ?? null,
			learning_outcomes: course.learning_outcomes ?? null,
			learning_outcomes_en: course.learning_outcomes_en ?? null,
			course_contents: course.course_contents ?? null,
			course_contents_en: course.course_contents_en ?? null,
			literature_required: course.literature_required ?? null,
			literature_recommended: course.literature_recommended ?? null,
			special_requirements: course.special_requirements ?? null,
			prerequisites: course.prerequisites ?? null,
			blocked_by_course_idents: conditions.blocked_by_course_idents,
			blocked_by_mode: conditions.blocked_by_mode,
			excluded_after_course_idents: conditions.excluded_after_course_idents,
			concurrent_exclusion_idents: conditions.concurrent_exclusion_idents,
			recommended_before_course_idents: conditions.recommended_before_course_idents,
			ects: course.ects ?? null,
			mode_of_delivery: course.mode_of_delivery ?? null,
			mode_of_completion: course.mode_of_completion ?? null,
			languages: course.languages ?? null,
			level: course.level ?? null,
			year_of_study: course.year_of_study ?? null,
			semester: course.semester ?? null,
			year: course.year ?? null,
			faculty: course.faculty ? { id: course.faculty.id, title: course.faculty.title ?? null } : null,
			units: course.units.map(unit => CourseService.toMCPUnit(unit)),
			assessments: course.assessments.map(a => ({
				id: a.id,
				course_id: a.course_id,
				method: a.method ?? null,
				method_en: a.method_en ?? null,
				weight: a.weight ?? null
			}))
		}
	}

	private static toMCPUnit(unit: CourseWithRelations['units'][number]): MCPCourseUnit {
		return {
			id: unit.id,
			course_id: unit.course_id,
			lecturer: unit.lecturer ?? null,
			capacity: unit.capacity ?? null,
			note: unit.note ?? null,
			has_exceptions: unit.has_exceptions,
			slots: unit.slots.map((slot): MCPCourseUnitSlot => ({
				id: slot.id,
				unit_id: slot.unit_id,
				// The shared query already normalised the slot type and day; only the row typing is wider.
				type: slot.type as MCPCourseUnitSlot['type'],
				frequency: slot.frequency ?? null,
				date: slot.date ?? null,
				day: slot.day as Day | null,
				time_from: slot.time_from,
				time_to: slot.time_to,
				location: slot.location ?? null
			}))
		}
	}
}
