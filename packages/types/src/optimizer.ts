import type { AcademicSemester, CourseUnitType, Day, TimeSelection, WeekParity } from './domain.js'

/** Limits applied to a timetable search: credit range, times that must stay free, preferred days and the longest run of consecutive minutes. */
export interface SolverConstraints {
	credit_min?: number
	credit_max?: number
	/** Times that must stay free. Classes on single dates count by the weekday of the date. */
	blackout_windows?: TimeSelection[]
	/** Only a preference: other days cost points but are not ruled out. */
	preferred_days?: Day[]
	max_consecutive_minutes?: number
}

/**
 * Optimizer-side mirror of the web app's SelectedCourseUnit with the note of the class added, so OptimizerCandidateDTO.units
 * loads into the timetable store without remapping. It lives here because packages/types never imports from apps/web.
 */
export interface SelectedCourseUnitDTO {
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
	timeFrom: number
	timeTo: number
	location?: string
	lecturer?: string
	/** Text InSIS puts at the class, often the group of students it is reserved for. */
	note?: string
	ects?: number
	snapshotAvailableTypes?: CourseUnitType[]
	period?: AcademicSemester
}

/** Penalty score of one candidate timetable, split by criterion. Lower is better; `total` is their weighted sum. */
export interface ScoreBreakdownDTO {
	campus_conflicts: number
	gap_minutes: number
	off_preferred_days: number
	/** Number of uninterrupted runs longer than `max_consecutive_minutes`. */
	long_study_blocks: number
	total: number
}

/** One timetable proposed by the optimizer, with its score. `units` holds every meeting of the chosen classes. */
export interface OptimizerCandidateDTO {
	units: SelectedCourseUnitDTO[]
	score: ScoreBreakdownDTO
}

/** Names of a course, for messages about it. */
export interface OptimizerCourseRef {
	course_id: number
	course_ident: string
	/** The name in the language the course is taught in. */
	course_title: string
	course_title_cs: string
	course_title_en: string
}

/** A candidate timetable found after dropping one course from the basket. */
export interface RemovalCandidateDTO extends OptimizerCandidateDTO {
	dropped_course: OptimizerCourseRef
}

/** A candidate whose only clashes are on single dates, listed so the student can judge them. */
export interface NearCandidateDTO extends OptimizerCandidateDTO {
	/** Each clash with its `DD.MM.YYYY` date and the codes of both courses. */
	date_clashes: { date: string; course_idents: [string, string] }[]
}

/** One entry per tried course, sorted by best_candidate.score.total ascending (nulls last). */
export interface ExploreResultDTO extends OptimizerCourseRef {
	ects: number | null
	/** Best conflict-free timetable found for basket + this course; null if no schedule exists. */
	best_candidate: OptimizerCandidateDTO | null
}

/**
 * Why no full timetable was found: nothing in the basket has published times, the credits of the basket are outside the
 * wanted range, the blocked times rule out every class of a course, or the courses clash with each other.
 */
export type OptimizeFailure = 'nothing_to_place' | 'credits_too_low' | 'credits_too_high' | 'blocked_times' | 'clash'

/** Result of an optimizer run in either mode. */
export interface OptimizeResponseDTO {
	full_candidates: OptimizerCandidateDTO[]
	/** Only filled when there is no full candidate. */
	removal_candidates: RemovalCandidateDTO[]
	/** Only filled when there is no full candidate. */
	near_candidates: NearCandidateDTO[]
	/** Null when the basket fits. In explore mode a reason here means the basket failed before any course was tried. */
	failure: OptimizeFailure | null
	/** Courses with no published times. They are in no candidate and their credits are not counted. */
	unscheduled_courses: OptimizerCourseRef[]
	/** Courses that lost every class of some kind to the blocked times. */
	blocked_courses: OptimizerCourseRef[]
	/** Credits of the basket courses that can be placed. */
	credits: number
	/** True when a better timetable may exist: not every combination was tried, and the best one found, if any, has a fault. */
	partial: boolean
	/** True when more course_ids were supplied than MAX_POOL_SIZE and the excess was dropped before solving. */
	pool_truncated: boolean
	/** Only present in 'explore' mode: one entry per tried course that has published times, best fit first. */
	explore_results?: ExploreResultDTO[]
}

/** Optimizer request: the basket and its constraints, a build or explore mode, and optional locked units. Explore mode needs `explore_course_ids`. */
export interface OptimizeRequest {
	course_ids: number[]
	constraints: SolverConstraints
	mode: 'build' | 'explore'
	/** Units that must be used. Each must belong to one of the requested courses. */
	locked_unit_ids?: number[]
	/** Required when mode === 'explore': courses to try adding to course_ids one at a time. */
	explore_course_ids?: number[]
}
