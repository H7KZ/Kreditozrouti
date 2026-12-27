import type {
	AcademicSemester,
	CourseUnitType,
	Day,
	InSISSemester,
	InSISStudyPlanCourseCategory,
	InSISStudyPlanCourseGroup,
	KnownCampus,
	SlotFrequency,
	TimeSelection,
	WeekParity
} from './domain.js'

// Filters

/** Request body of `POST /courses`: search filters for the course list, paged with `limit` and `offset`. */
export interface CoursesFilter {
	/** `list` leaves out the syllabus texts ({@link CourseTextsDTO}). The default is `full`. */
	detail?: 'list' | 'full'
	/** `false` leaves `facets` empty, which is most of the work of an answer. For requests that only need courses or their number. */
	facets?: boolean
	ids?: number[]
	idents?: string[]
	title?: string
	search?: string
	semesters?: InSISSemester[]
	years?: number[]
	faculty_ids?: string[]
	levels?: string[]
	languages?: string[]
	include_times?: TimeSelection[]
	exclude_times?: TimeSelection[]
	lecturers?: string[]
	/** Courses with at least one slot on any of these campuses. Combined with `include_times`, the same slot must match both. */
	campuses?: KnownCampus[]
	study_plan_ids?: number[]
	groups?: InSISStudyPlanCourseGroup[]
	categories?: InSISStudyPlanCourseCategory[]
	ects?: number[]
	mode_of_completions?: string[]
	mode_of_deliveries?: string[]
	assessment_methods?: string[]
	completed_course_idents?: string[]
	/** Courses rated at least this well on Studolog, 1 to 5. Unrated courses never match. */
	studolog_min_score?: number
	/** Difficulties as Studolog writes them, for example `lehké`. Unrated courses never match. */
	studolog_difficulties?: string[]
	sort_by?: 'ident' | 'title' | 'ects' | 'faculty' | 'year' | 'semester' | 'studolog'
	sort_dir?: 'asc' | 'desc'
	limit: number
	offset: number
}

/** Request body of `POST /study_plans`: search filters for study plans, paged with `limit` and `offset`. */
export interface StudyPlansFilter {
	ids?: number[]
	idents?: string[]
	title?: string
	semesters?: InSISSemester[]
	years?: number[]
	faculty_ids?: string[]
	levels?: string[]
	mode_of_studies?: string[]
	study_lengths?: string[]
	has_course_ids?: number[]
	has_course_idents?: string[]
	sort_by: 'ident' | 'title' | 'faculty_id' | 'year' | 'semester' | 'level'
	sort_dir: 'asc' | 'desc'
	limit: number
	offset: number
}

/** Request body of `POST /study_plans/courses`: the study plans whose courses are returned. */
export interface StudyPlanCoursesFilter {
	study_plan_ids: number[]
}

/** One option of a search facet in a response, with the number of results it counts. */
export interface FacetItem {
	value: string | number | Date | null
	count: number
}

/** Paging block of a search response. `count` is the number of rows in this page, `total` the number of matches across all pages. */
export interface PaginationMeta {
	limit: number
	offset: number
	count: number
	total: number
}

// Response DTOs

/** Faculty as returned in search responses. `is_schedule_publicly_visible` is the public-timetable flag the scraper reports for the faculty. */
export interface FacultyDTO {
	id: string
	created_at: string
	updated_at: string
	title: string | null
	is_schedule_publicly_visible: boolean
}

/** One assessment method of a course. `method_en` is the English label of `method`. */
export interface CourseAssessmentDTO {
	id: number
	course_id: number
	created_at: string
	updated_at: string
	method: string | null
	method_en: string | null
	weight: number | null
}

/** One scheduled slot of a course unit. Times are minutes from midnight. */
export interface CourseUnitSlotDTO {
	id: number
	unit_id: number
	created_at: string
	updated_at: string
	type: CourseUnitType | null
	frequency: SlotFrequency | null
	date: string | null
	day: Day | null
	time_from: number | null
	time_to: number | null
	location: string | null
}

/** One teaching unit of a course, with its lecturer, capacity and slots. */
export interface CourseUnitDTO {
	id: number
	course_id: number
	created_at: string
	updated_at: string
	lecturer: string | null
	capacity: number | null
	note: string | null
	/** InSIS lists exceptions to the times of this class. We do not know which: only people signed in to InSIS see them. */
	has_exceptions?: boolean
	slots: CourseUnitSlotDTO[]
}

/** A course as listed in a study plan, with the group and category the plan assigns to it. */
export interface StudyPlanCourseDTO {
	id: number
	study_plan_id: number
	course_id: number | null
	course_ident: string
	created_at: string
	updated_at: string
	group: InSISStudyPlanCourseGroup
	category: InSISStudyPlanCourseCategory
}

/** Syllabus texts of a course. Half of an InSIS page, so a list request with `detail: 'list'` leaves them out. `_en` fields hold the English text. */
export interface CourseTextsDTO {
	required_work_experience: string | null
	aims_of_the_course: string | null
	learning_outcomes: string | null
	course_contents: string | null
	special_requirements: string | null
	guarantors: string | null
	last_modified_date: string | null
	study_load: string | null
	literature_required: string | null
	literature_recommended: string | null
	aims_of_the_course_en: string | null
	learning_outcomes_en: string | null
	course_contents_en: string | null
	special_requirements_en: string | null
	literature_required_en: string | null
	literature_recommended_en: string | null
	required_work_experience_en: string | null
}

/** Course as returned by the search API, mapped from the scraped InSIS course. `_en` fields hold the English text; `languages` and `lecturers` are pipe-delimited. */
export interface CourseDTO extends Partial<CourseTextsDTO> {
	id: number
	faculty_id: string | null
	created_at: string
	updated_at: string
	url: string
	ident: string
	title: string | null
	title_cs: string | null
	title_en: string | null
	ects: number | null
	mode_of_delivery: string | null
	mode_of_completion: 'exam' | 'credit' | 'defense' | null
	languages: string | null
	level: string | null
	year_of_study: number | null
	semester: InSISSemester | null
	year: number | null
	lecturers: string | null
	prerequisites: string | null
	recommended_programmes: string | null
	prerequisites_en: string | null
	recommended_programmes_en: string | null
	blocked_by_course_idents: string[] | null
	/** Whether all of `blocked_by_course_idents` are needed or any one of them. With `mixed` only `prerequisites` explains it, for example "after 3BE322 or as a student of another faculty". */
	blocked_by_mode: 'all' | 'any' | 'mixed' | null
	excluded_after_course_idents: string[] | null
	concurrent_exclusion_idents: string[] | null
	recommended_before_course_idents: string[] | null
	/** One completed course out of each group is required. Null when no completed course is certain to be required. */
	required_course_groups: string[][] | null
}

/** Course with its faculty, units, assessments and study plan links, as returned in search results. */
export interface CourseWithRelationsDTO extends CourseDTO {
	faculty: FacultyDTO | null
	units: CourseUnitDTO[]
	assessments: CourseAssessmentDTO[]
	study_plans: StudyPlanCourseDTO[]
	/** Null is a course without a rating. Missing means it was not looked up yet: ask `GET /courses/:ident/studolog`. */
	studolog?: StudologStatsDTO | null
}

/** Study plan as returned by the search API, mapped from the scraped InSIS plan. */
export interface StudyPlanDTO {
	id: number
	faculty_id: string | null
	created_at: string
	updated_at: string
	url: string
	ident: string | null
	title: string | null
	semester: InSISSemester | null
	year: number | null
	level: string | null
	mode_of_study: string | null
	study_length: string | null
}

/** Study plan with its faculty and course links, as returned in search results. */
export interface StudyPlanWithRelationsDTO extends StudyPlanDTO {
	faculty: FacultyDTO | null
	courses: Pick<StudyPlanCourseDTO, 'study_plan_id' | 'course_ident' | 'group' | 'category'>[]
}

/** Response of `POST /courses`: one page of courses, facet options for the filter panel and paging metadata. `facets.time_range` holds `min_time` and `max_time` in minutes from midnight. */
export interface CoursesResponseDTO {
	data: CourseWithRelationsDTO[]
	facets: {
		faculties: FacetItem[]
		days: FacetItem[]
		campuses: FacetItem[]
		lecturers: FacetItem[]
		languages: FacetItem[]
		levels: FacetItem[]
		semesters: FacetItem[]
		years: FacetItem[]
		groups: FacetItem[]
		categories: FacetItem[]
		ects: FacetItem[]
		modes_of_completion: FacetItem[]
		assessment_methods: FacetItem[]
		studolog_difficulties: FacetItem[]
		time_range: { min_time: number; max_time: number }
	}
	meta: PaginationMeta
}

/** Response of `POST /study_plans`: one page of study plans, facet options and paging metadata. */
export interface StudyPlansResponseDTO {
	data: StudyPlanWithRelationsDTO[]
	facets: {
		faculties: FacetItem[]
		levels: FacetItem[]
		semesters: FacetItem[]
		years: FacetItem[]
		modes_of_studies: FacetItem[]
		study_lengths: FacetItem[]
	}
	meta: PaginationMeta
}

/** What a student needs to recognise a course in a long list. */
export type CourseNameDTO = Pick<CourseDTO, 'id' | 'ident' | 'title' | 'title_cs' | 'title_en' | 'ects' | 'mode_of_completion'>

/** Response of `POST /study_plans/courses`: the courses of the requested plans, with `count` and `total` only and no paging fields. */
export interface StudyPlanCoursesResponseDTO {
	data: CourseNameDTO[]
	meta: {
		count: number
		total: number
	}
}

// Share DTOs

/** One selected timetable unit saved by a share link. The fields are a snapshot of the course at save time; `snapshotAvailableTypes` lists the unit types the course offered when the unit was added. */
export interface ShareableUnit {
	courseId: number
	courseIdent: string
	courseTitle: string
	courseTitleCs: string
	courseTitleEn: string
	unitId: number
	unitType: CourseUnitType
	slotId: number
	day?: Day
	date?: string
	weeks?: WeekParity
	/** Null for a class InSIS lists without a time, as is `timeTo`. */
	timeFrom: number | null
	timeTo: number | null
	location?: string
	lecturer?: string
	ects?: number
	snapshotAvailableTypes?: CourseUnitType[]
	/** Semester of the course. Missing on links made before it was recorded. */
	period?: AcademicSemester
}

/** Body of `POST /share`: the selected units to save; ShareCreateController caps their number. */
export interface ShareCreateRequest {
	units: ShareableUnit[]
}

/** Response of `POST /share`: the id of the saved share, used by `GET /share/:id`. */
export interface ShareCreateResponse {
	id: string
}

/** Response of `GET /share/:id`: the units saved under that share id. */
export interface ShareGetResponse {
	units: ShareableUnit[]
	/** ISO time the link was made. Missing on links made before it was recorded. */
	createdAt?: string
}

// iCal DTOs

/** One unit to export into a calendar file. Mirrors `ShareableUnit` without `ects` and `snapshotAvailableTypes`. */
export interface ICalUnit {
	courseId: number
	courseIdent: string
	courseTitle: string
	courseTitleCs: string
	courseTitleEn: string
	unitId: number
	unitType: CourseUnitType
	slotId: number
	day?: Day
	date?: string
	weeks?: WeekParity
	/** Null for a class InSIS lists without a time, as is `timeTo`. */
	timeFrom: number | null
	timeTo: number | null
	location?: string
	lecturer?: string
}

/** Per-slot override of the calendar event title, location and description. Without a matching config the unit course title and location are used, and the description defaults to the course ident and lecturer. */
export interface ICalConfig {
	slotId: number
	title: string
	location: string
	description: string
}

/** Body of `POST /ical`: units to export, optional slot overrides and the semester range. Recurring events run from `semesterStart` to `semesterEnd`, both inclusive. */
export interface ICalCreateRequest {
	units: ICalUnit[]
	configs: ICalConfig[]
	semesterStart: string // YYYY-MM-DD
	semesterEnd: string // YYYY-MM-DD
	/** Name the calendar app shows. */
	name?: string
}

/** Response of `POST /ical`: the id used by `GET /ical/:id`. */
export interface ICalCreateResponse {
	id: string
}

// Admin DTOs

/** Job counts of the scraper request queue, as reported by BullMQ, for `GET /admin/stats`. */
export interface QueueStats {
	active: number
	waiting: number
	delayed: number
	completed: number
	failed: number
	paused: number
}

/** A BullMQ job scheduler on the request queue, with its cron pattern and next run time, for `GET /admin/stats`. */
export interface SchedulerInfo {
	id: string
	name: string
	pattern: string
	nextRun: string | null
}

/** Row counts of the main tables, for `GET /admin/stats`. */
export interface DbTotals {
	courses: number
	studyPlans: number
	faculties: number
}

/** Freshness of the stored courses of one faculty, for `GET /admin/stats`. `avgAgeHours` is the average time since the last update. */
export interface FacultyStats {
	facultyId: string
	facultyTitle: string | null
	courseCount: number
	avgAgeHours: number
	oldestUpdatedAt: string
	newestUpdatedAt: string
}

/** Number of courses not updated for more than `thresholdDays` days, for `GET /admin/stats`. */
export interface StaleCourseCount {
	thresholdDays: number
	count: number
}

/** A recent failed request-queue job listed in `GET /admin/stats`, with its failure reason and input data. */
export interface FailedJob {
	id: string | undefined
	name: string
	failedReason: string | undefined
	processedOn: number | undefined
	data: Record<string, unknown>
}

/** A recent completed request-queue job listed in `GET /admin/stats`, with its input data. */
export interface CompletedJob {
	id: string | undefined
	name: string
	finishedOn: number | undefined
	processedOn: number | undefined
	data: Record<string, unknown>
}

/** One failed API request from the recent-errors log shown in `GET /admin/stats`. `duration_ms` is the request duration. */
export interface RecentError {
	status: number
	method: string
	path: string
	query?: Record<string, unknown>
	/** The visitor's network, such as `203.0.113.0/24`, never the full address. */
	ip?: string
	duration_ms: number
	timestamp: string
}

/** API error counts for the last 24 hours, hourly buckets and recent errors, shown in `GET /admin/stats`. */
export interface ErrorMetrics {
	last24h: {
		total4xx: number
		total5xx: number
		byStatus: Record<string, number>
		topPaths: { path: string; count: number }[]
	}
	hourly: {
		hour: string
		errors4xx: number
		errors5xx: number
	}[]
	recent: RecentError[]
}

/** Student ratings of a course on Studolog. Either field can be null while the course has too few ratings. */
export interface StudologStatsDTO {
	score: number | null
	difficulty: string | null
}

/** Response of `GET /courses/:ident/studolog`. `stats` is null when no rating is available. */
export interface StudologStatsResponseDTO {
	stats: StudologStatsDTO | null
}

/** Longest free text a bug report accepts. */
export const BUG_REPORT_MAX_LENGTH = 1000

/** Body of `POST /bug-report`. */
export interface BugReportRequest {
	message: string
	/** Page the visitor was on, with share ids and the query already removed; the API removes them again. */
	path: string
}

/**
 * Why a bug report was not delivered: it was empty, too long or malformed, this visitor sent too many, the shared daily
 * budget is used up, the feature is not configured, or Discord did not take the message.
 */
export type BugReportErrorCode = 'invalid' | 'rate-limited' | 'daily-budget' | 'disabled' | 'delivery-failed'

/** Response of `POST /bug-report`. */
export type BugReportResponse = { ok: true } | { ok: false; code: BugReportErrorCode }

/** Response of `GET /admin/stats`, combining scraper queue, database and error metrics. */
export interface AdminStatsResponse {
	/** `request`: pages to fetch. `response`: results to store, and the checks the api runs itself. */
	queue: { request: QueueStats; response: QueueStats }
	schedulers: SchedulerInfo[]
	database: {
		totals: DbTotals
		facultyBreakdown: FacultyStats[]
		staleCourses: StaleCourseCount[]
		recentlyUpdated: number
	}
	recentJobs: {
		failed: FailedJob[]
		completed: CompletedJob[]
	}
	errorMetrics: ErrorMetrics
}
