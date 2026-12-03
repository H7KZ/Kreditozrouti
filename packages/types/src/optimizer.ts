import type { CourseUnitType, Day, TimeSelection } from './domain.js'

/** Limits applied to a timetable search: course lists, credit range, blackout windows, preferred days and the longest run of consecutive minutes. */
export interface SolverConstraints {
	required_course_ids?: number[]
	excluded_course_ids?: number[]
	credit_min?: number
	credit_max?: number
	/** Reuses the same TimeSelection shape as CoursesFilter.exclude_times. */
	blackout_windows?: TimeSelection[]
	preferred_days?: Day[]
	max_consecutive_minutes?: number
}

/**
 * Optimizer-side mirror of the web app's SelectedCourseUnit, field for field, so OptimizerCandidateDTO.units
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
	timeFrom: number
	timeTo: number
	location?: string
	lecturer?: string
	ects?: number
	snapshotAvailableTypes?: CourseUnitType[]
}

/** Penalty score of one candidate timetable, split by criterion. Lower is better; `total` is their weighted sum. */
export interface ScoreBreakdownDTO {
	campus_conflicts: number
	gap_minutes: number
	off_preferred_days: number
	long_study_blocks: number
	total: number
}

/** One conflict-free timetable proposed by the optimizer, with its score and the unit ids that differ from the current selection. */
export interface OptimizerCandidateDTO {
	units: SelectedCourseUnitDTO[]
	score: ScoreBreakdownDTO
	/** Unit IDs that differ from the student's current selection, for diff highlighting. */
	changed_unit_ids: number[]
}

/** A candidate timetable found after dropping one course from the basket; the dropped course is named in the candidate. */
export interface RemovalCandidateDTO extends OptimizerCandidateDTO {
	dropped_course_id: number
	dropped_course_title: string
}

/** One entry per explore_course_id, sorted by best_candidate.score.total ascending (nulls last). */
export interface ExploreResultDTO {
	course_id: number
	course_ident: string
	course_title: string
	course_title_cs: string
	course_title_en: string
	ects: number | null
	/** Best conflict-free timetable found for basket + this course; null if no schedule exists. */
	best_candidate: OptimizerCandidateDTO | null
}

/** Optimizer result: full timetables in build mode, removal candidates, and explore results in explore mode. Flags report a timed-out search and a truncated course pool. */
export interface OptimizeResponseDTO {
	full_candidates: OptimizerCandidateDTO[]
	removal_candidates: RemovalCandidateDTO[]
	/** True if the timeout guard fired before the search space was exhausted. */
	partial: boolean
	/** Only present in 'add' mode when a clean slot required unlocking one existing course. */
	unlocked_course_id?: number
	/** True when more course_ids were supplied than MAX_POOL_SIZE and the excess was dropped before solving. */
	pool_truncated: boolean
	/** Only present in 'explore' mode: one entry per explored course, best-fit first. */
	explore_results?: ExploreResultDTO[]
}

/** Optimizer request: the basket and its constraints, a build or explore mode, and optional locked units. Explore mode needs `explore_course_ids`. */
export interface OptimizeRequest {
	course_ids: number[]
	constraints: SolverConstraints
	mode: 'build' | 'explore'
	locked_unit_ids?: number[]
	/** Required when mode === 'explore': courses to try adding to course_ids one at a time. */
	explore_course_ids?: number[]
}
