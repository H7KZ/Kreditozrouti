/** English weekday keys, Monday first. Used for the `day` fields of timetable data; InSIS labels are in InSISDayValues. */
export const DayValues = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const
export type Day = (typeof DayValues)[number]

/** Kinds of course unit, used for timetable selections and their share snapshots. */
export const CourseUnitTypeValues = ['lecture', 'exercise', 'seminar'] as const
export type CourseUnitType = (typeof CourseUnitTypeValues)[number]

/** InSIS semester codes, as stored on course, study plan and academic period rows. */
export const InSISSemesterValues = ['LS', 'ZS'] as const
export type InSISSemester = (typeof InSISSemesterValues)[number]

/** Time window in minutes from midnight (0-1439), optionally pinned to a weekday or a calendar date. */
export interface TimeSelection {
	slot_id?: number
	day?: Day | null
	date?: Date | null
	time_from: number
	time_to: number
}

/** Czech weekday labels exactly as InSIS prints them, Monday first. Slot rows store these strings, so they must match InSIS text. */
export const InSISDayValues = ['Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota', 'Neděle'] as const
export type InSISDay = (typeof InSISDayValues)[number]

/** Category of a course in an InSIS study plan (compulsory, elective, language and similar). */
export const InSISStudyPlanCourseCategoryValues = [
	'compulsory',
	'elective',
	'language',
	'state_exam',
	'prohibited',
	'beyond_scope',
	'exchange_program',
	'physical_education'
] as const
export type InSISStudyPlanCourseCategory = (typeof InSISStudyPlanCourseCategoryValues)[number]

/** Group of a course in an InSIS study plan, such as faculty-specific or university-wide. */
export const InSISStudyPlanCourseGroupValues = [
	'faculty_specific',
	'university_wide',
	'field_specific_bachelor',
	'field_specific_master',
	'minor_specialization'
] as const
export type InSISStudyPlanCourseGroup = (typeof InSISStudyPlanCourseGroupValues)[number]

/** Job types the scraper queue accepts. Each name carries the `InSIS:` prefix of the source system and the entity it scrapes. */
export type ScraperJob =
	| 'InSIS:Catalog'
	| 'InSIS:Course'
	| 'InSIS:StudyPlans'
	| 'InSIS:StudyPlan'
	| 'InSIS:AcademicSchedules'
	| 'InSIS:AcademicSchedule'
	| 'InSIS:FacultyTimetables'
	| 'InSIS:FacultyTimetable'
	| 'InSIS:GapSweep'
	| 'InSIS:RegistrationScrape'

/** VSE campus of a room location, derived from its prefix by `getCampus` in core. `unknown` covers locations with no recognised prefix. */
export type Campus = 'jizni-mesto' | 'zizkov' | 'unknown'

/** Campuses a course search can be narrowed to. */
export const KnownCampusValues = ['zizkov', 'jizni-mesto'] as const
export type KnownCampus = (typeof KnownCampusValues)[number]

/** A slot on the timeline used for conflict checks: a weekday or a date plus a time window in minutes from midnight. */
export interface ScheduledUnit {
	day?: Day
	date?: string
	timeFrom: number
	timeTo: number
	location?: string
}

/** Unit metadata carried with a scheduled slot. `snapshotAvailableTypes` is captured when the course is added, so later course changes do not alter it. */
export interface ScheduledCourseUnit {
	unitType: CourseUnitType
	snapshotAvailableTypes?: CourseUnitType[]
}

/** Filter key for a group of InSIS assessment methods (for example the final test or oral exam group). Each key expands to its method labels in core. */
export type AssessmentBucketKey = 'final_test' | 'oral_exam' | 'ongoing_tests' | 'paper_project' | 'presentation' | 'activity'
