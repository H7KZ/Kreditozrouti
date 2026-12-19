import type { CourseStatus, CourseStatusType } from '@web/types'
import type { EffectScope, Ref } from 'vue'
import { computed, effectScope, ref, watch } from 'vue'
import { useCoursesStore, useFiltersStore, useTimetableStore } from '@web/stores'

/**
 * Composable for filtering courses by their timetable status.
 * Supports multi-select filtering for:
 * - All selected courses
 * - Courses with conflicts
 * - Courses with incomplete unit selections
 * - Specific course idents
 */
export function useCourseStatusFilter() {
	const timetableStore = useTimetableStore()
	const coursesStore = useCoursesStore()
	const filtersStore = useFiltersStore()

	// Filter state
	const selectedStatuses: Ref<CourseStatusType[]> = ref([])
	const selectedCourseIdents: Ref<string[]> = ref([])

	/**
	 * All course statuses from timetable store
	 */
	const allCourseStatuses = computed<CourseStatus[]>(() => Array.from(timetableStore.courseStatuses.values()))

	/**
	 * Count of courses by status type
	 */
	const statusCounts = computed(() => {
		const counts = {
			selected: 0,
			conflict: 0,
			'campus-conflict': 0,
			incomplete: 0
		}

		for (const status of allCourseStatuses.value) {
			counts[status.status]++
		}

		return counts
	})

	/**
	 * Total selected courses count
	 */
	const totalSelectedCount = computed(() => timetableStore.selectedCourseIds.length)

	/**
	 * Courses that have hard time conflicts
	 */
	const coursesWithConflicts = computed<CourseStatus[]>(() => allCourseStatuses.value.filter(s => s.status === 'conflict'))

	/**
	 * Courses that have campus travel-time conflicts (softer, no hard overlap)
	 */
	const coursesWithCampusConflicts = computed<CourseStatus[]>(() => allCourseStatuses.value.filter(s => s.status === 'campus-conflict'))

	/**
	 * Courses that have incomplete selections
	 */
	const coursesWithIncomplete = computed<CourseStatus[]>(() => allCourseStatuses.value.filter(s => s.status === 'incomplete'))

	/** Courses to look at again, worst problem first. */
	const problems = computed<CourseStatus[]>(() => [...coursesWithConflicts.value, ...coursesWithCampusConflicts.value, ...coursesWithIncomplete.value])

	/**
	 * Whether any status filter is active
	 */
	const isFilteringByStatus = computed(() => selectedStatuses.value.length > 0)

	/**
	 * Whether any course ident filter is active
	 */
	const isFilteringByCourse = computed(() => selectedCourseIdents.value.length > 0)

	/**
	 * Whether any filter is active
	 */
	const isFiltering = computed(() => isFilteringByStatus.value || isFilteringByCourse.value)

	/**
	 * Get all course idents that should be shown based on current filters.
	 * When filtering by conflict, includes ALL courses involved in conflicts.
	 */
	const filteredCourseIdents = computed<string[]>(() => {
		if (!isFiltering.value) return []

		const idents = new Set<string>()

		// Add courses based on status filters
		for (const status of selectedStatuses.value) {
			if (status === 'selected') {
				// Add all selected courses
				for (const courseStatus of allCourseStatuses.value) {
					idents.add(courseStatus.ident)
				}
			} else if (status === 'conflict') {
				// Add ALL courses involved in conflicts (both sides)
				for (const courseStatus of coursesWithConflicts.value) {
					idents.add(courseStatus.ident)
					// Also add courses they conflict WITH
					for (const conflictIdent of courseStatus.conflictsWith) {
						idents.add(conflictIdent)
					}
				}
			} else if (status === 'campus-conflict') {
				for (const courseStatus of coursesWithCampusConflicts.value) {
					idents.add(courseStatus.ident)
					for (const conflictIdent of courseStatus.campusConflictsWith) {
						idents.add(conflictIdent)
					}
				}
			} else if (status === 'incomplete') {
				for (const courseStatus of coursesWithIncomplete.value) {
					idents.add(courseStatus.ident)
				}
			}
		}

		// Add specifically selected course idents
		for (const ident of selectedCourseIdents.value) {
			idents.add(ident)

			// If this course has conflicts, also add conflicting courses
			const courseStatus = allCourseStatuses.value.find(c => c.ident === ident)
			if (courseStatus?.status === 'conflict') {
				for (const conflictIdent of courseStatus.conflictsWith) {
					idents.add(conflictIdent)
				}
			}
			if (courseStatus?.status === 'campus-conflict') {
				for (const conflictIdent of courseStatus.campusConflictsWith) {
					idents.add(conflictIdent)
				}
			}
		}

		return Array.from(idents)
	})

	function toggleStatusFilter(status: CourseStatusType) {
		const index = selectedStatuses.value.indexOf(status)
		if (index === -1) {
			selectedStatuses.value.push(status)
		} else {
			selectedStatuses.value.splice(index, 1)
		}
		applyFilters()
	}

	/**
	 * Toggle a specific course filter
	 */
	function toggleCourseFilter(ident: string) {
		const index = selectedCourseIdents.value.indexOf(ident)
		if (index === -1) {
			selectedCourseIdents.value.push(ident)
		} else {
			selectedCourseIdents.value.splice(index, 1)
		}
		applyFilters()
	}

	function clearFilters() {
		selectedStatuses.value = []
		selectedCourseIdents.value = []
		applyFilters()
	}

	/**
	 * Apply filters to the courses store
	 */
	function applyFilters() {
		if (filteredCourseIdents.value.length > 0) {
			filtersStore.filters.idents = filteredCourseIdents.value
		} else {
			filtersStore.filters.idents = []
		}
		filtersStore.filters.offset = 0
		coursesStore.fetchCourses()
	}

	/**
	 * Check if a status is currently selected
	 */
	function isStatusSelected(status: CourseStatusType): boolean {
		return selectedStatuses.value.includes(status)
	}

	/**
	 * Check if a course ident is currently selected
	 */
	function isCourseSelected(ident: string): boolean {
		return selectedCourseIdents.value.includes(ident)
	}

	// The filters can be reset from elsewhere; a status left selected here would then claim a filter that is gone.
	watch(
		() => filtersStore.filters.idents?.length ?? 0,
		count => {
			if (count > 0) return
			selectedStatuses.value = []
			selectedCourseIdents.value = []
		}
	)

	return {
		statusCounts,
		totalSelectedCount,
		problems,
		isFiltering,
		toggleStatusFilter,
		toggleCourseFilter,
		clearFilters,
		isStatusSelected,
		isCourseSelected
	}
}

// Detached from the component that asks first, which may unmount before the others.
let scope: EffectScope | null = null
let sharedInstance: ReturnType<typeof useCourseStatusFilter> | null = null

export function useSharedCourseStatusFilter(): ReturnType<typeof useCourseStatusFilter> {
	if (!sharedInstance) {
		scope = effectScope(true)
		sharedInstance = scope.run(useCourseStatusFilter)!
	}
	return sharedInstance
}

/** Forgets the selection when the visitor leaves the planner. */
export function resetCourseStatusFilter() {
	scope?.stop()
	scope = null
	sharedInstance = null
}
