import type { AcademicSemester, CourseUnitType, Day, InSISSemester, InSISStudyPlanCourseCategory, InSISStudyPlanCourseGroup, SlotFrequency } from './domain.js'

/** Faculty summary for the MCP server. `id` is the faculty code used in other tool inputs. */
export interface MCPFaculty {
	id: string
	title: string | null
}

/** One timetable slot of a course unit. Times are minutes from midnight (0-1439) and null when unknown. */
export interface MCPCourseUnitSlot {
	id: number
	unit_id: number
	type: CourseUnitType | null
	frequency: SlotFrequency | null
	date: string | null
	day: Day | null
	time_from: number | null
	time_to: number | null
	location: string | null
}

/** A course unit with its slots. `capacity` is the size of the group, never the number of free seats. */
export interface MCPCourseUnit {
	id: number
	course_id: number
	lecturer: string | null
	capacity: number | null
	note: string | null
	/** InSIS lists exceptions to the times of this class, without saying publicly which. */
	has_exceptions?: boolean
	slots: MCPCourseUnitSlot[]
}

/** One assessment method of a course. `method_en` is the English label of `method`. */
export interface MCPCourseAssessment {
	id: number
	course_id: number
	method: string | null
	method_en: string | null
	weight: number | null
}

/**
 * Course with its faculty, units and assessments, as the optimizer and the MCP server load it. It still carries
 * lecturer names, so the MCP server builds its answers from it and never sends it as it is.
 */
export interface MCPCourse {
	id: number
	/** InSIS page the record was read from. */
	url: string
	/** ISO time of the last read from InSIS. */
	last_scraped_at: string | null
	faculty_id: string | null
	ident: string
	title: string | null
	title_cs: string | null
	title_en: string | null
	aims_of_the_course: string | null
	aims_of_the_course_en: string | null
	learning_outcomes: string | null
	learning_outcomes_en: string | null
	course_contents: string | null
	course_contents_en: string | null
	literature_required: string | null
	literature_recommended: string | null
	special_requirements: string | null
	/** Enrolment conditions as InSIS words them. The code lists below are read from this text. */
	prerequisites: string | null
	blocked_by_course_idents: string[] | null
	blocked_by_mode: 'all' | 'any' | 'mixed' | null
	excluded_after_course_idents: string[] | null
	concurrent_exclusion_idents: string[] | null
	recommended_before_course_idents: string[] | null
	ects: number | null
	mode_of_delivery: string | null
	mode_of_completion: string | null
	languages: string | null
	level: string | null
	year_of_study: number | null
	semester: InSISSemester | null
	year: number | null
	faculty: { id: string; title: string | null } | null
	units: MCPCourseUnit[]
	assessments: MCPCourseAssessment[]
}

/** A course entry of a study plan. Titles, credits and semesters are missing for a code that is not in the course data. */
export interface MCPStudyPlanCourse {
	course_ident: string
	group: InSISStudyPlanCourseGroup
	category: InSISStudyPlanCourseCategory
	title_cs: string | null
	title_en: string | null
	ects: number | null
	/** Semesters the course data has the course in. */
	taught_in: AcademicSemester[]
}

/** Study plan summary for the MCP server. `semester` and `year` say when the students it is for started. */
export interface MCPStudyPlan {
	id: number
	url: string
	faculty_id: string | null
	ident: string | null
	title: string | null
	level: string | null
	mode_of_study: string | null
	study_length: string | null
	year: number | null
	semester: InSISSemester | null
}

/** Study plan with every course code it lists. */
export interface MCPStudyPlanDetail extends MCPStudyPlan {
	courses: MCPStudyPlanCourse[]
}
