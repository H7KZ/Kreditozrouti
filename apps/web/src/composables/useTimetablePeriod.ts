import { computed, watch } from 'vue'
import { fetchCourses } from '@web/services'
import { useFiltersStore } from '@web/stores/filters.store'
import { useTimetableStore } from '@web/stores/timetable.store'

/** Compares the semester of the courses in the timetable with the one being planned. */
export function useTimetablePeriod() {
	const timetableStore = useTimetableStore()
	const filtersStore = useFiltersStore()

	const undatedCourseIds = computed(() => [...new Set(timetableStore.selectedUnits.filter(u => !u.period).map(u => u.courseId))])
	const asked = new Set<number>()

	watch(
		undatedCourseIds,
		async ids => {
			const unasked = ids.filter(id => !asked.has(id))
			if (unasked.length === 0) return
			unasked.forEach(id => asked.add(id))
			try {
				const { data } = await fetchCourses({ ids: unasked, limit: unasked.length })
				timetableStore.recordPeriods(data)
			} catch {
				// Only the notice depends on this; it stays hidden.
			}
		},
		{ immediate: true }
	)

	/** Semester of the first course that belongs to another one than is being planned, or null. */
	const otherPeriod = computed(() => {
		const planned = filtersStore.period
		if (!planned) return null
		const unit = timetableStore.selectedUnits.find(u => u.period && (u.period.year !== planned.year || u.period.semester !== planned.semester))
		return unit?.period ?? null
	})

	return { otherPeriod }
}
