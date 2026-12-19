<script setup lang="ts">
import type { CourseStatus, CourseStatusType } from '@web/types'
import { useI18n } from 'vue-i18n'
import { useCourseLabels } from '@web/composables'
import { useSharedCourseStatusFilter } from '@web/composables/useCourseStatusFilter'
import IconAlertTriangle from '~icons/lucide/alert-triangle'
import IconCalendarX from '~icons/lucide/calendar-x'
import IconMapPin from '~icons/lucide/map-pin'

/** Courses of the timetable that need another look. Ticking one narrows the list to it and to what it collides with. */

const { t } = useI18n()
const { getUnitTypeLabel } = useCourseLabels()
const { problems, toggleCourseFilter, isCourseSelected } = useSharedCourseStatusFilter()

const ICONS: Partial<Record<CourseStatusType, typeof IconMapPin>> = {
	conflict: IconCalendarX,
	'campus-conflict': IconMapPin,
	incomplete: IconAlertTriangle
}

function describe(course: CourseStatus): string {
	if (course.status === 'conflict') return t('components.filters.CourseStatusFilter.conflictsWith', { courses: course.conflictsWith.join(', ') })
	if (course.status === 'campus-conflict')
		return t('components.filters.CourseStatusFilter.campusConflictsWith', { courses: course.campusConflictsWith.join(', ') })
	return t('components.filters.CourseStatusFilter.missingTypes', { types: course.missingTypes.map(getUnitTypeLabel).join(', ') })
}
</script>

<template>
	<fieldset v-if="problems.length > 0" class="mb-3 border-b border-(--insis-border-light) pb-3">
		<legend class="insis-label">{{ $t('components.filters.CourseStatusFilter.title') }}</legend>
		<label v-for="course in problems" :key="course.id" :class="['insis-checkbox-label items-start py-1', isCourseSelected(course.ident) && 'active']">
			<input type="checkbox" class="insis-checkbox mt-0.5" :checked="isCourseSelected(course.ident)" @change="toggleCourseFilter(course.ident)" />
			<span class="min-w-0 flex-1">
				<span class="block font-medium">{{ course.ident }}</span>
				<span :class="['block text-xs', course.status === 'conflict' ? 'text-(--insis-danger)' : 'text-(--insis-warning)']">{{
					describe(course)
				}}</span>
			</span>
			<component
				:is="ICONS[course.status]"
				:class="['mt-0.5 h-3.5 w-3.5 shrink-0', course.status === 'conflict' ? 'text-(--insis-danger)' : 'text-(--insis-warning)']"
				aria-hidden="true"
			/>
		</label>
	</fieldset>
</template>
