import type { CoursesFilter, FacetItem } from '@kreditozrouti/types'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCoursesStore } from '@web/stores/courses.store'
import { useFiltersStore } from '@web/stores/filters.store'

export interface FilterFacet {
	key: string
	label: string
	hint?: string
	facets: FacetItem[]
	/** Locale section that names the values. Without it the raw value is shown. */
	translations?: string
	selected?: (string | number)[]
	set: (values: string[]) => void
	searchable?: boolean
	/** Shown in the order the server sends, because the values form a scale. */
	ordered?: boolean
	visible?: boolean
	defaultCollapsed: boolean
}

/** Counts courses without the detail. The filters offer only what a course has. */
const NOT_STATED = 'not_stated'

/** The checkbox filters: their values, names and setters, shared by the filter panel and the active filter chips. */
export function useFilterFacets() {
	const { t } = useI18n({ useScope: 'global' })
	const coursesStore = useCoursesStore()
	const filtersStore = useFiltersStore()

	const facets = computed(() => {
		const hasStudyPlan = (filtersStore.filters.study_plan_ids?.length ?? 0) > 0
		const all: FilterFacet[] = [
			{
				key: 'studolog_difficulties',
				label: t('components.filters.FilterPanel.studologDifficulty'),
				facets: coursesStore.facets.studolog_difficulties,
				translations: 'studologDifficulties',
				selected: filtersStore.filters.studolog_difficulties,
				set: (difficulties: string[]) => filtersStore.setFilter('studolog_difficulties', difficulties),
				ordered: true,
				defaultCollapsed: true
			},
			{
				key: 'campuses',
				label: t('components.filters.FilterPanel.campus'),
				hint: t('components.filters.FilterPanel.campusHint'),
				facets: coursesStore.facets.campuses,
				translations: 'campuses',
				selected: filtersStore.filters.campuses,
				set: (campuses: string[]) => filtersStore.setFilter('campuses', campuses as CoursesFilter['campuses']),
				defaultCollapsed: false
			},
			{
				key: 'groups',
				label: t('components.filters.FilterPanel.courseGroups'),
				facets: coursesStore.facets.groups,
				translations: 'courseGroups',
				selected: filtersStore.filters.groups,
				set: (groups: string[]) => filtersStore.setFilter('groups', groups as CoursesFilter['groups']),
				visible: hasStudyPlan,
				defaultCollapsed: false
			},
			{
				key: 'categories',
				label: t('components.filters.FilterPanel.category'),
				facets: coursesStore.facets.categories,
				translations: 'courseCategories',
				selected: filtersStore.filters.categories,
				set: (categories: string[]) => filtersStore.setFilter('categories', categories as CoursesFilter['categories']),
				visible: hasStudyPlan,
				defaultCollapsed: false
			},
			{
				key: 'levels',
				label: t('components.filters.FilterPanel.studyLevel'),
				facets: coursesStore.facets.levels,
				translations: 'courseLevels',
				selected: filtersStore.filters.levels,
				set: (levels: string[]) => filtersStore.setFilter('levels', levels),
				defaultCollapsed: true
			},
			{
				key: 'languages',
				label: t('components.filters.FilterPanel.language'),
				facets: coursesStore.facets.languages,
				translations: 'courseLanguages',
				selected: filtersStore.filters.languages,
				set: (languages: string[]) => filtersStore.setFilter('languages', languages),
				defaultCollapsed: false
			},
			{
				key: 'lecturers',
				label: t('components.filters.FilterPanel.lecturers'),
				facets: coursesStore.facets.lecturers,
				selected: filtersStore.filters.lecturers,
				set: (lecturers: string[]) => filtersStore.setFilter('lecturers', lecturers),
				searchable: true,
				defaultCollapsed: true
			},
			{
				key: 'ects',
				label: t('components.filters.FilterPanel.ectsCredits'),
				facets: coursesStore.facets.ects,
				selected: filtersStore.filters.ects?.map(String),
				set: (values: string[]) => filtersStore.setFilter('ects', values.map(Number)),
				defaultCollapsed: true
			},
			{
				key: 'modes_of_completion',
				label: t('components.filters.FilterPanel.completionMode'),
				facets: coursesStore.facets.modes_of_completion,
				translations: 'courseModesOfCompletion',
				selected: filtersStore.filters.mode_of_completions,
				set: (modes: string[]) => filtersStore.setFilter('mode_of_completions', modes),
				defaultCollapsed: false
			},
			{
				key: 'assessment_methods',
				label: t('components.filters.FilterPanel.assessmentMethods'),
				facets: coursesStore.facets.assessment_methods,
				translations: 'assessmentMethods',
				selected: filtersStore.filters.assessment_methods,
				set: (methods: string[]) => filtersStore.setFilter('assessment_methods', methods),
				defaultCollapsed: true
			},
			{
				key: 'faculties',
				label: t('components.filters.FilterPanel.faculties'),
				facets: coursesStore.facets.faculties,
				translations: 'faculties',
				selected: filtersStore.filters.faculty_ids,
				set: (ids: string[]) => filtersStore.setFilter('faculty_ids', ids),
				defaultCollapsed: true
			}
		]
		return all.filter(facet => facet.visible !== false).map(facet => ({ ...facet, facets: facet.facets.filter(({ value }) => value !== NOT_STATED) }))
	})

	return facets
}
