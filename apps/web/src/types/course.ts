import type {
	CoursesFilter,
	CoursesResponseDTO,
	CourseUnitDTO,
	CourseUnitType,
	CourseWithRelationsDTO,
	Day,
	InSISSemester,
	PaginationMeta,
	TimeSelection,
	WeekParity
} from '@kreditozrouti/types'

export type { CourseUnitType } from '@kreditozrouti/types'

export interface CoursesState {
	filters: CoursesFilter
	courses: CourseWithRelationsDTO[]
	facets: CoursesResponseDTO['facets']
	pagination: PaginationMeta
	loading: boolean
	error: string | null
	expandedCourseIds: Set<number>
	hideConflictingCourses: boolean
	timetableExcludeTimes: TimeSelection[]
}

export type CourseUnitWithSlots = CourseUnitDTO

/** A semester. `year` is the first calendar year of its academic year, so LS 2026 is the summer of 2027. */
export interface Period {
	year: number
	semester: InSISSemester
}

export interface SelectedCourseUnit {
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
	/** Set when the class meets only in odd or only in even calendar weeks. */
	weeks?: WeekParity
	timeFrom: number
	timeTo: number
	location?: string
	lecturer?: string
	ects?: number
	snapshotAvailableTypes?: CourseUnitType[]
	/** Semester of the course. Missing on timetables saved before it was recorded and on ones opened from a share link. */
	period?: Period
}

export interface UnitGroup {
	types: CourseUnitType[]
	units: CourseUnitWithSlots[]
}

export type UnitGroupMap = Map<string, UnitGroup>

export interface CourseStatus {
	id: number
	ident: string
	title: string
	titleCs: string
	titleEn: string
	status: 'selected' | 'conflict' | 'campus-conflict' | 'incomplete'
	conflictsWith: string[]
	campusConflictsWith: string[]
	missingTypes: CourseUnitType[]
}

export type CourseStatusType = 'selected' | 'conflict' | 'campus-conflict' | 'incomplete'

export type ConflictType = 'hard' | 'campus'

export interface SlotConflictInfo {
	slotId: number
	conflictingUnits: SelectedCourseUnit[]
	conflictType?: ConflictType
}
