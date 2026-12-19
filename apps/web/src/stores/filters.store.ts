import type { CoursesFilter, TimeSelection } from '@kreditozrouti/types'
import type { Period } from '@web/types'
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { getPeriodsForLastYears, getUpcomingPeriod } from '@kreditozrouti/core/domain/period'

function createDefaultFilters(): CoursesFilter {
	return {
		ids: [],
		idents: [],
		title: '',
		search: '',
		semesters: [],
		years: [],
		faculty_ids: [],
		levels: [],
		languages: [],
		campuses: [],
		include_times: [],
		exclude_times: [],
		lecturers: [],
		study_plan_ids: [],
		groups: [],
		categories: [],
		ects: [],
		mode_of_completions: [],
		mode_of_deliveries: [],
		assessment_methods: [],
		completed_course_idents: [],
		studolog_min_score: undefined,
		studolog_difficulties: [],
		sort_by: undefined,
		sort_dir: undefined,
		limit: 50,
		offset: 0
	}
}

export const useFiltersStore = defineStore('filters', () => {
	const filters = ref<CoursesFilter>(createDefaultFilters())
	const hideConflictingCourses = ref(false)
	const timetableExcludeTimes = ref<TimeSelection[]>([])
	const fitScoreActive = ref(false)

	/** Semester the list is narrowed to. Null shows every semester, which only makes sense within a study plan. */
	const period = computed<Period | null>(() => {
		const [year] = filters.value.years ?? []
		const [semester] = filters.value.semesters ?? []
		return year !== undefined && semester ? { year, semester } : null
	})

	/** The semester students plan for now and the one before it. */
	const periodOptions = getPeriodsForLastYears(1)

	function setPeriod(next: Period | null) {
		filters.value.years = next ? [next.year] : []
		filters.value.semesters = next ? [next.semester] : []
		filters.value.offset = 0
	}

	const mergedExcludeTimes = computed<TimeSelection[]>(() => {
		const manual = filters.value.exclude_times ?? []
		const timetable = hideConflictingCourses.value ? timetableExcludeTimes.value : []
		return [...manual, ...timetable]
	})

	const activeFilterCount = computed(() => {
		const f = filters.value
		let count = 0
		if (f.title) count++
		if (f.search) count++
		if (f.faculty_ids?.length) count++
		if (f.levels?.length) count++
		if (f.languages?.length) count++
		if (f.campuses?.length) count++
		if (f.lecturers?.length) count++
		if (f.groups?.length) count++
		if (f.categories?.length) count++
		if (f.ects?.length) count++
		if (f.mode_of_completions?.length) count++
		if (f.assessment_methods?.length) count++
		if (f.studolog_min_score !== undefined) count++
		if (f.studolog_difficulties?.length) count++
		if (f.include_times?.length) count++
		if (f.exclude_times?.length) count++
		if (hideConflictingCourses.value) count++
		return count
	})

	const hasActiveFilters = computed(() => activeFilterCount.value > 0)

	function setFilter<K extends keyof CoursesFilter>(key: K, value: CoursesFilter[K]) {
		filters.value[key] = value
		filters.value.offset = 0
	}

	function addIncludeTime(timeSelection: TimeSelection) {
		if (!filters.value.include_times) filters.value.include_times = []
		filters.value.include_times.push(timeSelection)
		filters.value.offset = 0
	}

	function removeIncludeTime(index: number) {
		filters.value.include_times?.splice(index, 1)
		filters.value.offset = 0
	}

	function clearIncludeTimes() {
		filters.value.include_times = []
		filters.value.offset = 0
	}

	function addExcludeTime(timeSelection: TimeSelection) {
		if (!filters.value.exclude_times) filters.value.exclude_times = []
		filters.value.exclude_times.push(timeSelection)
		filters.value.offset = 0
	}

	function removeExcludeTime(index: number) {
		filters.value.exclude_times?.splice(index, 1)
		filters.value.offset = 0
	}

	function clearExcludeTimes() {
		filters.value.exclude_times = []
		filters.value.offset = 0
	}

	function initializeFromWizard(studyPlanIds: number[], completedIdents: string[]) {
		if (studyPlanIds.length > 0) {
			filters.value.study_plan_ids = [...studyPlanIds]
		}
		if (completedIdents.length > 0) {
			filters.value.completed_course_idents = [...completedIdents]
		}
		if (!period.value) setPeriod(getUpcomingPeriod())
	}

	function syncTimetableExcludeTimes(times: TimeSelection[]) {
		timetableExcludeTimes.value = [...times]
	}

	function toggleHideConflicting(timetableTimes: TimeSelection[]) {
		hideConflictingCourses.value = !hideConflictingCourses.value
		timetableExcludeTimes.value = hideConflictingCourses.value ? [...timetableTimes] : []
		filters.value.offset = 0
	}

	function resetFilters(studyPlanIds: number[], completedIdents: string[]) {
		const keptPeriod = period.value
		filters.value = createDefaultFilters()
		setPeriod(keptPeriod ?? (studyPlanIds.length === 0 ? getUpcomingPeriod() : null))
		if (studyPlanIds.length > 0) filters.value.study_plan_ids = [...studyPlanIds]
		if (completedIdents.length > 0) filters.value.completed_course_idents = [...completedIdents]
		hideConflictingCourses.value = false
		timetableExcludeTimes.value = []
	}

	function resetAll() {
		filters.value = createDefaultFilters()
		hideConflictingCourses.value = false
		timetableExcludeTimes.value = []
	}

	return {
		filters,
		hideConflictingCourses,
		timetableExcludeTimes,
		fitScoreActive,
		period,
		periodOptions,
		setPeriod,
		mergedExcludeTimes,
		activeFilterCount,
		hasActiveFilters,
		setFilter,
		addIncludeTime,
		removeIncludeTime,
		clearIncludeTimes,
		addExcludeTime,
		removeExcludeTime,
		clearExcludeTimes,
		initializeFromWizard,
		syncTimetableExcludeTimes,
		toggleHideConflicting,
		resetFilters,
		resetAll
	}
})
