import type { InSISDay, InSISSemester, InSISStudyPlanCourseCategory, InSISStudyPlanCourseGroup, SlotFrequency } from './domain.js'
import { ColumnType, Generated, Insertable, Selectable } from 'kysely'

/** Strips method members from a type, so a table class can be used as a plain row shape in Selectable and Insertable. */
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
export type ExcludeMethods<T> = { [K in keyof T as T[K] extends Function ? never : K]: T[K] }

/** Kysely table `insis_faculties`: one row per faculty. `id` is the faculty code that other tables store as `faculty_id`. */
export class FacultyTable {
	static readonly _table = 'insis_faculties' as const

	id!: string

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	title!: string | null
	is_schedule_publicly_visible!: ColumnType<boolean, boolean | undefined, boolean>
	/** Set when a scrape last confirmed the visibility flag. NULL means "never confirmed" and hides the faculty from the partner API. */
	schedule_visibility_checked_at!: ColumnType<Date, string | undefined, string | undefined> | null
}

export type Faculty<C = void, SP = void> = Selectable<FacultyTable> &
	(C extends void ? unknown : { courses: C[] }) &
	(SP extends void ? unknown : { study_plans: SP[] })
export type NewFaculty = Insertable<Omit<ExcludeMethods<FacultyTable>, 'id' | 'created_at' | 'updated_at'>>

export type FacultyWithRelations = Faculty<Course, StudyPlan>

/** Kysely table `insis_courses`: one row per course scraped from its InSIS course page. `ident` is the InSIS course code; `id` is the local key that unit and assessment rows reference. */
export class CourseTable {
	static readonly _table = 'insis_courses' as const

	id!: number

	faculty_id!: string | null

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	url!: string
	ident!: string
	title!: string | null
	title_cs!: string | null
	title_en!: string | null
	ects!: number | null
	mode_of_delivery!: string | null
	mode_of_completion!: string | null
	languages!: string | null
	level!: string | null
	year_of_study!: number | null
	semester!: InSISSemester | null
	year!: number | null
	lecturers!: string | null
	prerequisites!: string | null
	recommended_programmes!: string | null
	required_work_experience!: string | null
	blocked_by_course_idents!: ColumnType<string[] | null, string | null, string | null>
	excluded_after_course_idents!: ColumnType<string[] | null, string | null, string | null>
	concurrent_exclusion_idents!: ColumnType<string[] | null, string | null, string | null>
	recommended_before_course_idents!: ColumnType<string[] | null, string | null, string | null>
	/** One completed course out of each group is required. Null when no completed course is certain to be required. */
	required_course_groups!: ColumnType<string[][] | null, string | null, string | null>
	aims_of_the_course!: string | null
	learning_outcomes!: string | null
	course_contents!: string | null
	special_requirements!: string | null
	guarantors!: string | null
	last_modified_date!: string | null
	last_modified_by!: string | null
	study_load!: string | null
	literature_required!: string | null
	literature_recommended!: string | null
	aims_of_the_course_en!: string | null
	learning_outcomes_en!: string | null
	course_contents_en!: string | null
	special_requirements_en!: string | null
	literature_required_en!: string | null
	literature_recommended_en!: string | null
	prerequisites_en!: string | null
	recommended_programmes_en!: string | null
	required_work_experience_en!: string | null
	last_scraped_at!: ColumnType<Date, string | undefined, string | undefined> | null
	content_hash_cs!: string | null
	content_hash_en!: string | null
}

export type Course<F = void, U = void, A = void, SP = void> = Selectable<CourseTable> &
	(F extends void ? unknown : { faculty: F | null }) &
	(U extends void ? unknown : { units: U[] }) &
	(A extends void ? unknown : { assessments: A[] }) &
	(SP extends void ? unknown : { study_plans: SP[] })
export type NewCourse = Insertable<Omit<ExcludeMethods<CourseTable>, 'created_at' | 'updated_at'>>

/** A course with everything around it, as it is served. */
export type CourseWithRelations = Omit<Course<Faculty, CourseUnit<void, CourseUnitSlot>, CourseAssessment, StudyPlanCourse>, 'last_modified_by'>

/** Kysely table `insis_courses_assessments`: one row per assessment method of a course, linked by `course_id`. */
export class CourseAssessmentTable {
	static readonly _table = 'insis_courses_assessments' as const

	id!: Generated<number>
	course_id!: number

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	method!: string | null
	method_en!: string | null
	weight!: number | null
}

export type CourseAssessment<C = void> = Selectable<CourseAssessmentTable> &
	(C extends void
		? unknown
		: {
				course: C | null
			})
export type NewCourseAssessment = Insertable<Omit<ExcludeMethods<CourseAssessmentTable>, 'id' | 'created_at' | 'updated_at'>>

export type CourseAssessmentWithRelations = CourseAssessment<Course>

/** Kysely table `insis_courses_units`: one row per course unit (a group with its own lecturer, capacity and note), linked by `course_id`. */
export class CourseUnitTable {
	static readonly _table = 'insis_courses_units' as const

	id!: Generated<number>
	course_id!: number

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	lecturer!: string | null
	capacity!: number | null
	note!: string | null
	/** Whether InSIS lists exceptions to the times. The driver returns 0 or 1. */
	has_exceptions!: ColumnType<boolean, boolean | undefined, boolean>
}

export type CourseUnit<C = void, S = void> = Selectable<CourseUnitTable> &
	(C extends void ? unknown : { course: C | null }) &
	(S extends void ? unknown : { slots: S[] })
export type NewCourseUnit = Insertable<Omit<ExcludeMethods<CourseUnitTable>, 'id' | 'created_at' | 'updated_at'>>

export type CourseUnitWithRelations = CourseUnit<Course, CourseUnitSlot<CourseUnit<void, void>>>

/** Kysely table `insis_courses_units_slots`: one row per timetable slot of a course unit. `time_from` and `time_to` are minutes from midnight; `date` is set for one-off slots. */
export class CourseUnitSlotTable {
	static readonly _table = 'insis_courses_units_slots' as const

	id!: Generated<number>
	unit_id!: number

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	type!: string | null
	frequency!: SlotFrequency | null
	date!: string | null
	day!: InSISDay | null
	time_from!: number | null
	time_to!: number | null
	location!: string | null
}

export type CourseUnitSlot<C = void, U = void> = Selectable<CourseUnitSlotTable> &
	(C extends void ? unknown : { course: C | null }) &
	(U extends void ? unknown : { unit: U | null })
export type NewCourseUnitSlot = Insertable<Omit<ExcludeMethods<CourseUnitSlotTable>, 'id' | 'created_at' | 'updated_at'>>

export type CourseUnitSlotWithRelations = CourseUnitSlot<Course, CourseUnit<void, CourseUnitSlot<void>>>

/** Kysely table `insis_study_plans`: one row per InSIS study plan, belonging to a faculty. */
export class StudyPlanTable {
	static readonly _table = 'insis_study_plans' as const

	id!: Generated<number>
	faculty_id!: string | null

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	url!: string
	ident!: string | null
	title!: string | null
	semester!: InSISSemester | null
	year!: number | null
	level!: string | null
	mode_of_study!: string | null
	study_length!: string | null
}

export type StudyPlan<F = void, C = void> = Selectable<StudyPlanTable> &
	(F extends void ? unknown : { faculty: F | null }) &
	(C extends void ? unknown : { courses: C[] })
export type NewStudyPlan = Insertable<Omit<ExcludeMethods<StudyPlanTable>, 'id' | 'created_at' | 'updated_at'>>

export type StudyPlanWithRelations = StudyPlan<Faculty, Pick<StudyPlanCourse, 'study_plan_id' | 'course_ident' | 'group' | 'category'>>

/** Kysely table `insis_study_plans_courses`: one row per course placed in a study plan, with its group and category. Links the plan to the course row through `course_id` and keeps the InSIS `course_ident`. */
export class StudyPlanCourseTable {
	static readonly _table = 'insis_study_plans_courses' as const

	id!: Generated<number>
	study_plan_id!: number
	course_id!: number
	course_ident!: string

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	group!: InSISStudyPlanCourseGroup
	category!: InSISStudyPlanCourseCategory
}

export type StudyPlanCourse<SP = void, C = void> = Selectable<StudyPlanCourseTable> &
	(SP extends void ? unknown : { study_plan: SP | null }) &
	(C extends void ? unknown : { course: C | null })
export type NewStudyPlanCourse = Insertable<Omit<ExcludeMethods<StudyPlanCourseTable>, 'id' | 'created_at' | 'updated_at'>>

export type StudyPlanCourseWithRelations = StudyPlanCourse<StudyPlanTable, null>

/** Kysely table `insis_study_plans_course_idents`: one row per course code (ident) listed in a study plan, stored without a link to a course row. */
export class StudyPlanCourseIdentTable {
	static readonly _table = 'insis_study_plans_course_idents' as const

	id!: Generated<number>
	study_plan_id!: number
	course_ident!: string

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	group!: InSISStudyPlanCourseGroup
	category!: InSISStudyPlanCourseCategory
}

export type StudyPlanCourseIdent<SP = void> = Selectable<StudyPlanCourseIdentTable> &
	(SP extends void
		? unknown
		: {
				study_plan: SP | null
			})
export type NewStudyPlanCourseIdent = Insertable<Omit<ExcludeMethods<StudyPlanCourseIdentTable>, 'id' | 'created_at' | 'updated_at'>>

/** Kysely table `insis_academic_periods`: one row per academic period of a faculty, with its start and end. `insis_period_id` is the InSIS identifier of the period. */
export class AcademicPeriodTable {
	static readonly _table = 'insis_academic_periods' as const

	id!: Generated<number>
	insis_period_id!: number
	faculty_id!: string

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	semester!: InSISSemester | null
	year!: number
	level!: string | null
	starts_at!: ColumnType<Date, string, string>
	ends_at!: ColumnType<Date, string, string>
	last_scraped_at!: ColumnType<Date, string | undefined, string | undefined> | null
}

export type AcademicPeriod = Selectable<AcademicPeriodTable>
export type NewAcademicPeriod = Insertable<Omit<ExcludeMethods<AcademicPeriodTable>, 'id' | 'created_at' | 'updated_at'>>

/** Kysely table `insis_academic_schedule_events`: one titled event of an academic period, with optional start and end. */
export class AcademicScheduleEventTable {
	static readonly _table = 'insis_academic_schedule_events' as const

	id!: Generated<number>
	period_id!: number

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	title!: string
	starts_at!: ColumnType<Date, string | null, string | null> | null
	ends_at!: ColumnType<Date, string | null, string | null> | null
}

export type AcademicScheduleEvent = Selectable<AcademicScheduleEventTable>
export type NewAcademicScheduleEvent = Insertable<Omit<ExcludeMethods<AcademicScheduleEventTable>, 'id' | 'created_at' | 'updated_at'>>

/** A person who teaches or guarantees courses. The primary key is the InSIS person id (`/lide/clovek.pl?id=`), not generated. */
export class LecturerTable {
	static readonly _table = 'insis_lecturers' as const

	id!: number

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	name!: string
}

export type Lecturer = Selectable<LecturerTable>
export type NewLecturer = Insertable<Omit<ExcludeMethods<LecturerTable>, 'created_at' | 'updated_at'>>

/** Kysely table `insis_courses_lecturers`: join row linking a course to a lecturer. `role` tells whether the person teaches or guarantees the course. */
export class CourseLecturerTable {
	static readonly _table = 'insis_courses_lecturers' as const

	course_id!: number
	lecturer_id!: number

	created_at!: ColumnType<Date, string | undefined, never>

	role!: 'lecturer' | 'guarantor'
}

export type CourseLecturer = Selectable<CourseLecturerTable>
export type NewCourseLecturer = Insertable<Omit<ExcludeMethods<CourseLecturerTable>, 'created_at'>>

/** Kysely table `api_plans`: one row per partner API plan, with the request limits per minute and per day that apply to its consumers. */
export class ApiPlanTable {
	static readonly _table = 'api_plans' as const

	id!: Generated<number>

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	name!: string
	requests_per_minute!: number
	requests_per_day!: number
}

export type ApiPlan = Selectable<ApiPlanTable>
export type NewApiPlan = Insertable<Omit<ExcludeMethods<ApiPlanTable>, 'id' | 'created_at' | 'updated_at'>>

/** Kysely table `api_consumers`: one row per partner API consumer, assigned to one plan. `disabled_at` is set when the consumer is switched off. */
export class ApiConsumerTable {
	static readonly _table = 'api_consumers' as const

	id!: Generated<number>
	plan_id!: number

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	slug!: string
	name!: string
	contact_email!: string | null
	disabled_at!: ColumnType<Date, string | null | undefined, string | null> | null
}

export type ApiConsumer = Selectable<ApiConsumerTable>
export type NewApiConsumer = Insertable<Omit<ExcludeMethods<ApiConsumerTable>, 'id' | 'created_at' | 'updated_at'>>

/** Kysely table `api_keys`: one row per API key of a consumer. Only a lookup prefix and a SHA-256 hash of the key are stored. */
export class ApiKeyTable {
	static readonly _table = 'api_keys' as const

	id!: Generated<number>
	consumer_id!: number

	created_at!: ColumnType<Date, string | undefined, never>
	updated_at!: ColumnType<Date, string | undefined, string | undefined>

	/** Lookup id: the first characters of the secret part, safe to show. */
	prefix!: string
	/** Hex SHA-256 of the full key. The key itself is never stored. */
	key_hash!: string
	label!: string | null
	scopes!: ColumnType<string[], string, string>
	/** Browser origins this key may be used from, as canonical origins. NULL or empty means server-to-server only. */
	allowed_origins!: ColumnType<string[] | null, string | null | undefined, string | null>
	last_used_at!: ColumnType<Date, string | null | undefined, string | null> | null
	expires_at!: ColumnType<Date, string | null | undefined, string | null> | null
	revoked_at!: ColumnType<Date, string | null | undefined, string | null> | null
}

export type ApiKey = Selectable<ApiKeyTable>
export type NewApiKey = Insertable<Omit<ExcludeMethods<ApiKeyTable>, 'id' | 'created_at' | 'updated_at'>>

/** Hourly request aggregate per (consumer, key, route template, status class). */
export class ApiUsageHourlyTable {
	static readonly _table = 'api_usage_hourly' as const

	id!: Generated<number>
	consumer_id!: number
	key_id!: number

	hour!: ColumnType<Date, string, string>
	route!: string
	/** 2 for 2xx, 3 for 3xx, 4 for 4xx, 5 for 5xx. */
	status_class!: number
	request_count!: number
	total_duration_ms!: number
}

export type ApiUsageHourly = Selectable<ApiUsageHourlyTable>
export type NewApiUsageHourly = Insertable<Omit<ExcludeMethods<ApiUsageHourlyTable>, 'id'>>

/** Kysely table `studolog_ratings`: our copy of the student rating of one course code. Score and difficulty are both null when Studolog has none. */
export class StudologRatingTable {
	static readonly _table = 'studolog_ratings' as const

	ident!: string

	score!: number | null
	difficulty!: string | null

	checked_at!: ColumnType<Date, Date | undefined, Date | undefined>
}

type AllTableClasses =
	| typeof CourseTable
	| typeof CourseAssessmentTable
	| typeof CourseUnitTable
	| typeof CourseUnitSlotTable
	| typeof StudyPlanTable
	| typeof StudyPlanCourseTable
	| typeof StudyPlanCourseIdentTable
	| typeof FacultyTable
	| typeof AcademicPeriodTable
	| typeof AcademicScheduleEventTable
	| typeof LecturerTable
	| typeof CourseLecturerTable
	| typeof ApiPlanTable
	| typeof ApiConsumerTable
	| typeof ApiKeyTable
	| typeof ApiUsageHourlyTable
	| typeof StudologRatingTable

/** Kysely schema map: each MySQL table name (`_table`) maps to the instance type of its table class. Used as the type argument of `Kysely<Database>`. */
export type Database = {
	[T in AllTableClasses as T['_table']]: InstanceType<T>
}
