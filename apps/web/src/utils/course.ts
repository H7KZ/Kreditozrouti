import type { CourseUnitType, CourseWithRelationsDTO } from '@kreditozrouti/types'
import type { Period } from '@web/types'

export { getSlotType } from '@kreditozrouti/core/domain/insis'

/**
 * Get Tailwind/CSS color class for a unit type.
 *
 * @param type - Course unit type
 * @returns CSS class string
 */
export function getUnitTypeColorClass(type: CourseUnitType): string {
	const colors: Record<CourseUnitType, string> = {
		lecture: 'bg-(--insis-block-lecture)',
		exercise: 'bg-(--insis-block-exercise)',
		seminar: 'bg-(--insis-block-seminar)'
	}
	return colors[type] || colors.lecture
}

/**
 * Get badge CSS class for a course category.
 *
 * @param category - Course category string ('compulsory' | 'elective' | other)
 * @returns CSS class string
 */
export function getCategoryBadgeClass(category: string): string {
	switch (category) {
		case 'compulsory':
			return 'insis-badge-compulsory'
		case 'elective':
			return 'insis-badge-elective'
		default:
			return 'insis-badge-other'
	}
}

/** Page of a course in InSIS, or undefined for an address that does not lead there. */
export function insisUrl(address: string | null | undefined): string | undefined {
	return address?.startsWith('https://insis.vse.cz/') ? address : undefined
}

/** Semester a course row belongs to, or undefined for the few courses InSIS lists without one. */
export function getCoursePeriod(course: Pick<CourseWithRelationsDTO, 'year' | 'semester'>): Period | undefined {
	return course.year && course.semester ? { year: course.year, semester: course.semester } : undefined
}
