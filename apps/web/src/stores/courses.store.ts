import type { CoursesFilter, CoursesResponseDTO, CourseWithRelationsDTO } from '@kreditozrouti/types'
import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { keepStudologStats } from '@web/composables/useStudologStats'
import { i18n } from '@web/i18n'
import { fetchCourses as fetchCoursesFromService } from '@web/services/courseService'
import { useAnnouncerStore } from '@web/stores/announcer.store'
import { useFiltersStore } from '@web/stores/filters.store'
import { useTimetableStore } from '@web/stores/timetable.store'
import { useWizardStore } from '@web/stores/wizard.store'

/**
 * Manages course results, pagination, row expansion, and fetching.
 * Filter state lives in filtersStore - this store only owns result state.
 * The two sources of exclude_times (manual + timetable) are merged by filtersStore.
 */
export const useCoursesStore = defineStore('courses', () => {
	const { t } = i18n.global
	const announcer = useAnnouncerStore()
	const courses = ref<CourseWithRelationsDTO[]>([])
	const facets = ref<CoursesResponseDTO['facets']>({
		faculties: [],
		days: [],
		campuses: [],
		lecturers: [],
		languages: [],
		levels: [],
		semesters: [],
		years: [],
		groups: [],
		categories: [],
		ects: [],
		modes_of_completion: [],
		assessment_methods: [],
		studolog_difficulties: [],
		time_range: { min_time: 420, max_time: 1200 }
	})
	const pagination = ref({ limit: 50, offset: 0, count: 0, total: 0 })
	const loading = ref(false)
	const error = ref<string | null>(null)
	const expandedCourseIds = ref<Set<number>>(new Set())

	const totalPages = computed(() => Math.ceil(pagination.value.total / pagination.value.limit))
	const currentPage = computed(() => Math.floor(pagination.value.offset / pagination.value.limit) + 1)
	const hasNextPage = computed(() => currentPage.value < totalPages.value)
	const hasPrevPage = computed(() => currentPage.value > 1)

	let latestRequest = 0
	let running: AbortController | null = null
	/** Whether somebody can see the list. Without that, a change needs no request: the list asks when it opens. */
	let isListOpen = false

	async function fetchCourses(silent = false) {
		const filtersStore = useFiltersStore()
		const request = ++latestRequest
		running?.abort()
		running = new AbortController()
		isListOpen = true
		if (!silent) loading.value = true
		error.value = null

		try {
			const f = filtersStore.filters
			const mergedExclude = filtersStore.mergedExcludeTimes

			const payload: Partial<CoursesFilter> = {
				...f,
				ids: f.ids?.length ? f.ids : undefined,
				idents: f.idents?.length ? f.idents : undefined,
				title: f.title || undefined,
				semesters: f.semesters?.length ? f.semesters : undefined,
				years: f.years?.length ? f.years : undefined,
				faculty_ids: f.faculty_ids?.length ? f.faculty_ids : undefined,
				levels: f.levels?.length ? f.levels : undefined,
				languages: f.languages?.length ? f.languages : undefined,
				campuses: f.campuses?.length ? f.campuses : undefined,
				include_times: f.include_times?.length ? f.include_times : undefined,
				exclude_times: mergedExclude.length ? mergedExclude : undefined,
				lecturers: f.lecturers?.length ? f.lecturers : undefined,
				study_plan_ids: f.study_plan_ids?.length ? f.study_plan_ids : undefined,
				groups: f.groups?.length ? f.groups : undefined,
				categories: f.categories?.length ? f.categories : undefined,
				ects: f.ects?.length ? f.ects : undefined,
				mode_of_completions: f.mode_of_completions?.length ? f.mode_of_completions : undefined,
				mode_of_deliveries: f.mode_of_deliveries?.length ? f.mode_of_deliveries : undefined,
				assessment_methods: f.assessment_methods?.length ? f.assessment_methods : undefined,
				completed_course_idents: f.completed_course_idents?.length ? f.completed_course_idents : undefined,
				studolog_difficulties: f.studolog_difficulties?.length ? f.studolog_difficulties : undefined
			}

			const data = await fetchCoursesFromService(payload, running.signal)
			// A newer filter change is already on its way; this answer would put the list out of step with the filters.
			if (request !== latestRequest) return
			keepStudologStats(data.data)
			courses.value = data.data
			facets.value = data.facets
			pagination.value = data.meta

			// Announce result count to screen readers
			if (data.meta.total === 0) {
				announcer.announce(t('common.announcements.noCoursesFound'))
			} else {
				announcer.announce(t('common.announcements.coursesFound', { count: data.meta.total }))
			}
		} catch (e) {
			if (request !== latestRequest) return
			error.value = t('stores.wizardData.errors.loadCourses')
			console.error('Courses: Failed to fetch', e)
			announcer.announce(t('common.announcements.loadingError'), 'assertive')
		} finally {
			if (request === latestRequest) loading.value = false
		}
	}

	/** For the page that shows the list, when it goes away. */
	function closeList() {
		isListOpen = false
	}

	function initializeFromWizard() {
		const wizardStore = useWizardStore()
		const filtersStore = useFiltersStore()
		filtersStore.initializeFromWizard(wizardStore.studyPlanIds, wizardStore.completedCourseIdents)
	}

	function toggleCompletedCourse(courseIdent: string) {
		const wizardStore = useWizardStore()
		const filtersStore = useFiltersStore()
		wizardStore.toggleCompletedCourse(courseIdent)
		filtersStore.setFilter('completed_course_idents', [...wizardStore.completedCourseIdents])
		fetchCourses()
	}

	function isCourseCompleted(courseIdent: string): boolean {
		const filtersStore = useFiltersStore()
		return filtersStore.filters.completed_course_idents?.includes(courseIdent) ?? false
	}

	function goToPage(page: number) {
		const filtersStore = useFiltersStore()
		if (page < 1 || page > totalPages.value) return
		filtersStore.filters.offset = (page - 1) * filtersStore.filters.limit
	}

	function nextPage() {
		if (hasNextPage.value) goToPage(currentPage.value + 1)
	}

	function prevPage() {
		if (hasPrevPage.value) goToPage(currentPage.value - 1)
	}

	function setPageSize(size: number) {
		const filtersStore = useFiltersStore()
		filtersStore.filters.limit = size
		filtersStore.filters.offset = 0
	}

	function toggleCourseExpansion(courseId: number) {
		if (expandedCourseIds.value.has(courseId)) {
			expandedCourseIds.value.delete(courseId)
		} else {
			expandedCourseIds.value.add(courseId)
		}
	}

	function isCourseExpanded(courseId: number): boolean {
		return expandedCourseIds.value.has(courseId)
	}

	function collapseAllCourses() {
		expandedCourseIds.value.clear()
	}

	function updateCourse(updated: CourseWithRelationsDTO) {
		const idx = courses.value.findIndex(c => c.id === updated.id)
		if (idx !== -1) {
			courses.value[idx] = updated
		}
	}

	function resetFilters() {
		const wizardStore = useWizardStore()
		const filtersStore = useFiltersStore()
		filtersStore.resetFilters(wizardStore.studyPlanIds, wizardStore.completedCourseIdents)
		fetchCourses()
	}

	function resetAll() {
		courses.value = []
		expandedCourseIds.value.clear()
		const filtersStore = useFiltersStore()
		filtersStore.resetAll()
	}

	function toggleHideConflictingCourses() {
		const filtersStore = useFiltersStore()
		const timetableStore = useTimetableStore()
		filtersStore.toggleHideConflicting(timetableStore.selectedTimesForExclusion)
		filtersStore.filters.offset = 0
		fetchCourses()
	}

	// Sync collision filter when timetable changes while hide-conflicting is active
	const filtersStore = useFiltersStore()
	watch(
		() => filtersStore.timetableExcludeTimes,
		() => {
			if (filtersStore.hideConflictingCourses && isListOpen) {
				fetchCourses(true)
			}
		},
		{ deep: true }
	)

	return {
		courses,
		facets,
		pagination,
		loading,
		error,
		expandedCourseIds,
		// Pagination
		totalPages,
		currentPage,
		hasNextPage,
		hasPrevPage,
		// Actions
		fetchCourses,
		closeList,
		initializeFromWizard,
		toggleCompletedCourse,
		isCourseCompleted,
		goToPage,
		nextPage,
		prevPage,
		setPageSize,
		toggleCourseExpansion,
		isCourseExpanded,
		collapseAllCourses,
		updateCourse,
		resetFilters,
		resetAll,
		toggleHideConflictingCourses
	}
})
