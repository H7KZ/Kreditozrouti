import type { InSISSemester, InSISStudyPlanCourseCategory, InSISStudyPlanCourseGroup, ScraperJob } from './domain.js'

// InSIS scraper payloads

/** Faculty reference scraped from InSIS. `ident` is the InSIS faculty identifier. */
export interface ScraperInSISFaculty {
	ident: string | null
	title: string | null
}

/** One row of a course study load table, with the hours as text from InSIS. */
export interface ScraperInSISCourseStudyLoad {
	activity: string
	hours: string | null
}

/** Every course InSIS lists for one period, over all faculties. */
export interface ScraperInSISPeriodListing {
	semester: InSISSemester | null
	year: number
	course_ids: number[]
}

/** Course page URLs discovered in an InSIS catalog listing. */
export interface ScraperInSISCatalog {
	urls: string[]
	/** Only for periods whose every search succeeded, so a stored course that is not in here is not in the catalog. */
	complete_periods?: ScraperInSISPeriodListing[]
}

/** One assessment method scraped from a course page, with its weight as text. */
export interface ScraperInSISCourseAssessmentMethod {
	method: string | null
	method_en: string | null
	weight: string | null
}

/** One timetable slot as scraped, with the day and times still as text. */
export interface ScraperInSISCourseTimetableSlot {
	type: string | null
	frequency: string | null
	date: string | null
	day: string | null
	time_from: string | null
	time_to: string | null
	location: string | null
}

/** One teaching unit of a course timetable as scraped, with its lecturer, capacity and slots. */
export interface ScraperInSISCourseTimetableUnit {
	lecturer: string | null
	capacity: number | null
	note: string | null
	/** Whether InSIS lists exceptions to the times. What they are is shown only to people signed in. Absent in payloads from older scrapers. */
	has_exceptions?: boolean
	slots: ScraperInSISCourseTimetableSlot[] | null
}

/** A course-level lecturer or guarantor with the InSIS person id from the `/lide/clovek.pl?id=` link. */
export interface ScraperInSISCourseLecturer {
	id: number
	name: string
	role: 'lecturer' | 'guarantor'
}

/** Study plan a course belongs to, as listed on the course page. */
export interface ScraperInSISCourseStudyPlan {
	ident: string | null
	facultyIdent: string | null
	period: string | null
	mode_of_study: string | null
	group_code: string | null
}

/** Full course record scraped from an InSIS course page. It is sent to the API in `ScraperInSISCourseResponseJob`. */
export interface ScraperInSISCourse {
	id: number
	url: string
	url_id: number | null
	ident: string | null
	title: string | null
	title_cs: string | null
	title_en: string | null
	ects: string | null
	faculty: ScraperInSISFaculty | null
	mode_of_delivery: string | null
	mode_of_completion: string | null
	languages: string | null
	level: string | null
	year_of_study: string | null
	period: string | null
	lecturers: string | null
	guarantors: string | null
	/** Lecturers and guarantors that carry an InSIS person id. Absent in payloads from older scrapers. */
	lecturer_refs?: ScraperInSISCourseLecturer[]
	prerequisites: string | null
	recommended_programmes: string | null
	required_work_experience: string | null
	aims_of_the_course: string | null
	learning_outcomes: string | null
	course_contents: string | null
	assessment_methods: ScraperInSISCourseAssessmentMethod[] | null
	special_requirements: string | null
	literature_required: string | null
	literature_recommended: string | null
	aims_of_the_course_en: string | null
	learning_outcomes_en: string | null
	course_contents_en: string | null
	special_requirements_en: string | null
	literature_required_en: string | null
	literature_recommended_en: string | null
	prerequisites_en: string | null
	recommended_programmes_en: string | null
	required_work_experience_en: string | null
	last_modified_date: string | null
	last_modified_by: string | null
	study_load: ScraperInSISCourseStudyLoad[] | null
	/** Null when the page has no timetable section at all, which means the layout changed; an unscheduled course is `[]`. */
	timetable: ScraperInSISCourseTimetableUnit[] | null
	study_plans: ScraperInSISCourseStudyPlan[] | null
	content_hash_cs: string | null
	content_hash_en: string | null
}

/** Course row of a scraped study plan, with its group and category. */
export interface ScraperInSISStudyPlanCourse {
	id: number | null
	url: string | null
	ident: string
	group: InSISStudyPlanCourseGroup
	category: InSISStudyPlanCourseCategory
}

/** Study plan page scraped from InSIS, with its metadata and listed courses. */
export interface ScraperInSISStudyPlan {
	id: number
	url: string
	ident: string | null
	title: string | null
	faculty: ScraperInSISFaculty | null
	semester: InSISSemester | null
	year: number | null
	level: string | null
	mode_of_study: string | null
	study_length: string | null
	/** Null when no course row was found. A real plan always lists courses, so the API keeps the stored links. */
	courses: ScraperInSISStudyPlanCourse[] | null
}

/** Study plan page URLs discovered in an InSIS listing. */
export interface ScraperInSISStudyPlans {
	urls: string[]
}

/** One dated event inside an academic schedule period. */
export interface ScraperInSISAcademicScheduleEvent {
	title: string
	starts_at: string | null // "YYYY-MM-DDTHH:mm:00"
	ends_at: string | null // "YYYY-MM-DDTHH:mm:00"
}

/** Academic calendar of one InSIS period for one faculty and level, with its events. */
export interface ScraperInSISAcademicSchedule {
	insis_period_id: number
	faculty_ident: string
	semester: InSISSemester | null
	year: number
	level: string | null
	starts_at: string // "YYYY-MM-DD"
	ends_at: string // "YYYY-MM-DD"
	events: ScraperInSISAcademicScheduleEvent[]
}

/** Summary of an academic schedules refresh: the number of faculties and periods processed. */
export interface ScraperInSISAcademicSchedules {
	faculties_count: number
	periods_count: number
}

/** Summary of a faculty timetables refresh: the number of faculties processed. */
export interface ScraperInSISFacultyTimetables {
	faculties_count: number
}

/** Public-timetable flag of one faculty, as scraped from InSIS. */
export interface ScraperInSISFacultyTimetable {
	ident: string
	is_schedule_publicly_visible: boolean
}

// Job types

interface ScraperRequestJobBase {
	type: ScraperJob
	error?: { message: string }
}

/** Request job that discovers course page URLs in the InSIS catalog for the given faculties and periods. With `auto_queue_courses`, the scraper also queues course jobs for the URLs it finds. */
export interface ScraperInSISCatalogRequestJob extends ScraperRequestJobBase {
	type: 'InSIS:Catalog'
	faculties?: string[]
	periods?: { semester: InSISSemester | null; year: number }[]
	auto_queue_courses?: boolean
	allowed_idents?: string[]
	/** Send the complete listing of each period, so the API can look for stored courses that left the catalog. Needs `periods` and all faculties. */
	report_listing?: boolean
}

/** Request job that scrapes one InSIS course page. The `content_hash_*` fields carry the hashes of the stored content so the scraper can skip an unchanged page. */
export interface ScraperInSISCourseRequestJob extends ScraperRequestJobBase {
	type: 'InSIS:Course'
	url: string
	content_hash_cs?: string | null
	content_hash_en?: string | null
}

/** Request job that discovers study plan URLs for the given faculties and periods. With `auto_queue_study_plans`, the scraper also queues plan jobs for the URLs it finds. */
export interface ScraperInSISStudyPlansRequestJob extends ScraperRequestJobBase {
	type: 'InSIS:StudyPlans'
	faculties?: string[]
	periods?: { semester: InSISSemester | null; year: number }[]
	auto_queue_study_plans?: boolean
}

/** Request job that scrapes one InSIS study plan page. */
export interface ScraperInSISStudyPlanRequestJob extends ScraperRequestJobBase {
	type: 'InSIS:StudyPlan'
	url: string
}

/** Request job that refreshes the academic schedules of all faculties. Queued by a scheduler and the commands routes. */
export interface ScraperInSISAcademicSchedulesRequestJob extends ScraperRequestJobBase {
	type: 'InSIS:AcademicSchedules'
}

/** Request job that scrapes one academic schedule period for one faculty. The scraper queues these during the academic schedules refresh. */
export interface ScraperInSISAcademicScheduleRequestJob extends ScraperRequestJobBase {
	type: 'InSIS:AcademicSchedule'
	insis_faculty_id: number
	insis_period_id: number
	faculty_ident: string
	semester: InSISSemester | null
	year: number
	level: string | null
	starts_at: string // "YYYY-MM-DD"
	ends_at: string // "YYYY-MM-DD"
}

/** Request job that refreshes the public-timetable flags of all faculties. Queued by a scheduler and the commands routes. */
export interface ScraperInSISFacultyTimetablesRequestJob extends ScraperRequestJobBase {
	type: 'InSIS:FacultyTimetables'
}

/** Request job that reads the public-timetable flag of one faculty, identified by its InSIS id and name. */
export interface ScraperInSISFacultyTimetableRequestJob extends ScraperRequestJobBase {
	type: 'InSIS:FacultyTimetable'
	f_id: number
	name: string
}

/** Union of all jobs the API puts on the request queue for the scraper. The scraper dispatches them by `type`. */
export type ScraperRequestJob =
	| ScraperInSISCatalogRequestJob
	| ScraperInSISCourseRequestJob
	| ScraperInSISStudyPlansRequestJob
	| ScraperInSISStudyPlanRequestJob
	| ScraperInSISAcademicSchedulesRequestJob
	| ScraperInSISAcademicScheduleRequestJob
	| ScraperInSISFacultyTimetablesRequestJob
	| ScraperInSISFacultyTimetableRequestJob

interface ScraperResponseJobBase {
	type: ScraperJob
	error?: { message: string }
}

/** Response with the course page URLs found by a catalog request. The API acts only on `complete_periods`: it asks for the stored courses that are not listed. */
export interface ScraperInSISCatalogResponseJob extends ScraperResponseJobBase {
	type: 'InSIS:Catalog'
	catalog: ScraperInSISCatalog
}

/** Response with the scraped course for one course request. `course` is null when the course was not found; otherwise the API stores it in one transaction. */
export interface ScraperInSISCourseResponseJob extends ScraperResponseJobBase {
	type: 'InSIS:Course'
	course_id: number
	course: ScraperInSISCourse | null
	/** ISO time just before the page was requested. A repeated older result must not replace a newer row. Absent in jobs of older scrapers. */
	scraped_at?: string
}

/** Response with the study plan URLs found by a study plans request. The API handler makes no change for this type. */
export interface ScraperInSISStudyPlansResponseJob extends ScraperResponseJobBase {
	type: 'InSIS:StudyPlans'
	plans: ScraperInSISStudyPlans
}

/** Response with one scraped study plan. `plan` is null when the plan was not found; the API stores it in `ScraperResponseInSISStudyPlanJob`. */
export interface ScraperInSISStudyPlanResponseJob extends ScraperResponseJobBase {
	type: 'InSIS:StudyPlan'
	plan: ScraperInSISStudyPlan | null
}

/** Response summarising an academic schedules refresh. The API handler makes no change for this type. */
export interface ScraperInSISAcademicSchedulesResponseJob extends ScraperResponseJobBase {
	type: 'InSIS:AcademicSchedules'
	schedules: ScraperInSISAcademicSchedules
}

/** Response with one scraped academic schedule period, handled by the API academic schedule job. */
export interface ScraperInSISAcademicScheduleResponseJob extends ScraperResponseJobBase {
	type: 'InSIS:AcademicSchedule'
	schedule: ScraperInSISAcademicSchedule
}

/** Response summarising a faculty timetables refresh. The API handler makes no change for this type. */
export interface ScraperInSISFacultyTimetablesResponseJob extends ScraperResponseJobBase {
	type: 'InSIS:FacultyTimetables'
	data: ScraperInSISFacultyTimetables
}

/** Response with one faculty public-timetable flag, handled by the API faculty timetable job. */
export interface ScraperInSISFacultyTimetableResponseJob extends ScraperResponseJobBase {
	type: 'InSIS:FacultyTimetable'
	timetable: ScraperInSISFacultyTimetable
}

/** Response that starts the gap sweep. It carries no data; the API looks for study plan courses with no row for the period being planned and queues a catalog request for them. */
export interface ScraperInSISGapSweepResponseJob extends ScraperResponseJobBase {
	type: 'InSIS:GapSweep'
}

/**
 * Scheduled trigger for the daily study plan or catalog scrape. The API decides when it runs whether a registration is
 * near and which periods to request, so nothing in the payload can go stale while it waits in the scheduler.
 */
export interface ScraperInSISRegistrationScrapeResponseJob extends ScraperResponseJobBase {
	type: 'InSIS:RegistrationScrape'
	target: 'study_plans' | 'catalog'
}

/** Union of all payloads the scraper puts on the response queue for the API `ScraperResponseHandler`. */
export type ScraperResponseJob =
	| ScraperInSISCatalogResponseJob
	| ScraperInSISCourseResponseJob
	| ScraperInSISStudyPlansResponseJob
	| ScraperInSISStudyPlanResponseJob
	| ScraperInSISAcademicSchedulesResponseJob
	| ScraperInSISAcademicScheduleResponseJob
	| ScraperInSISFacultyTimetablesResponseJob
	| ScraperInSISFacultyTimetableResponseJob
	| ScraperInSISGapSweepResponseJob
	| ScraperInSISRegistrationScrapeResponseJob
