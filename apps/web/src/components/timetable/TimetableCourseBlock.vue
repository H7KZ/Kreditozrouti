<script setup lang="ts">
import type { CourseUnitType, SelectedCourseUnit } from '@web/types'
import type { CourseWithRelationsDTO } from '@kreditozrouti/types'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCourseLabels, useTimeUtils } from '@web/composables'
import { useCoursesStore, useTimetableStore } from '@web/stores'
import IconAlertTriangle from '~icons/lucide/alert-triangle'
import IconX from '~icons/lucide/x'

/*
 * TimetableCourseBlock
 * Renders a single course block on the timetable grid.
 * Color-coded by unit type, shows course info and remove action.
 * Shows warning icon when the course has missing unit types.
 */

const { t, te } = useI18n()
const { minutesToTime } = useTimeUtils()
const { getUnitCourseTitle } = useCourseLabels()
const timetableStore = useTimetableStore()
const coursesStore = useCoursesStore()

interface Props {
	unit: SelectedCourseUnit
	hasConflict?: boolean
	/** Whether this block has a campus travel-time conflict (softer warning, orange) */
	hasCampusConflict?: boolean
	/** Whether this block represents merged one-time slots */
	isMerged?: boolean
	/** Count of merged slots (for display) */
	mergedCount?: number
	/** Date range string for merged blocks */
	dateRange?: string
	/** Disables remove button and click interaction (used on share page) */
	readOnly?: boolean
}

interface Emits {
	(e: 'remove'): void

	(e: 'click'): void
}

const props = defineProps<Props>()
const emit = defineEmits<Emits>()

/** Check if course has missing unit types (needs action) */
const courseStatus = computed(() => {
	const courseUnits = timetableStore.getUnitsForCourse(props.unit.courseId)
	if (courseUnits.length === 0) return { needsAction: false, missingTypes: [] }

	// Find the full course from the courses store
	const fullCourse = coursesStore.courses.find((c: CourseWithRelationsDTO) => c.id === props.unit.courseId)
	if (!fullCourse) return { needsAction: false, missingTypes: [] }

	// Get all available unit types for this course
	const availableTypes = new Set<CourseUnitType>()
	for (const unit of fullCourse.units || []) {
		for (const slot of unit.slots || []) {
			if (slot.type) availableTypes.add(slot.type as CourseUnitType)
		}
	}

	// Get selected unit types
	const selectedTypes = new Set(courseUnits.map(u => u.unitType))

	// Find missing types
	const missingTypes: CourseUnitType[] = []
	for (const type of availableTypes) {
		if (!selectedTypes.has(type)) {
			missingTypes.push(type)
		}
	}

	// If there are missing types AND we have at least one selected, needs action
	return {
		needsAction: missingTypes.length > 0 && selectedTypes.size > 0,
		missingTypes
	}
})

/** Background color based on unit type */
const blockColorClass = computed(() => {
	if (props.unit.date) {
		return 'bg-(--insis-block-date-only)'
	}

	const typeColors: Record<CourseUnitType, string> = {
		lecture: 'bg-(--insis-block-lecture)',
		exercise: 'bg-(--insis-block-exercise)',
		seminar: 'bg-(--insis-block-seminar)'
	}
	return typeColors[props.unit.unitType] || 'bg-(--insis-block-lecture)'
})

/** Formatted time range */
const timeRange = computed(() => `${minutesToTime(props.unit.timeFrom)}-${minutesToTime(props.unit.timeTo)}`)

/** Unit type label */
const typeLabel = computed(() => {
	const key = `unitTypesShort.${props.unit.unitType}`
	return te(key) ? t(key) : props.unit.unitType
})

/** Warning tooltip text */
const warningTooltip = computed(() => {
	if (!courseStatus.value.needsAction) return ''

	const types = courseStatus.value.missingTypes
		.map(type => {
			const key = `unitTypes.${type}`
			return te(key) ? t(key) : type
		})
		.join(', ')

	return t('components.timetable.TimetableCourseBlock.missingTypesWarning', { types })
})
</script>

<template>
	<div
		:class="[
			'timetable-block group absolute right-0 left-0 min-h-6 overflow-hidden rounded-[3px] border border-black/15 text-[11px] leading-tight text-gray-900 transition-shadow hover:z-10 hover:shadow-(--insis-shadow)',
			blockColorClass,
			{
				'ring-2 ring-(--insis-danger)': hasConflict,
				'ring-2 ring-(--insis-warning)': hasCampusConflict && !hasConflict,
				'merged-block': isMerged
			}
		]"
	>
		<!-- Covers the block, so the remove button can sit beside it instead of inside another button. -->
		<button
			v-if="!readOnly"
			type="button"
			class="absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gray-900"
			:aria-label="$t('components.timetable.TimetableCourseBlock.courseBlockLabel', { code: unit.courseIdent, type: typeLabel, time: timeRange })"
			@click="emit('click')"
			@mousedown.stop
		/>
		<div class="pointer-events-none flex h-full flex-col p-1" :title="getUnitCourseTitle(unit)">
			<div class="flex items-start justify-between gap-1">
				<div class="flex min-w-0 items-center gap-1">
					<IconAlertTriangle v-if="courseStatus.needsAction" class="h-3 w-3 shrink-0 text-red-800" :aria-label="warningTooltip" />
					<span class="truncate text-xs font-semibold">{{ unit.courseIdent }}</span>
				</div>
				<div class="flex items-center gap-0.5">
					<span
						v-if="isMerged && mergedCount && mergedCount > 1"
						class="shrink-0 rounded bg-white/70 px-1 text-[10px] font-medium"
						:title="$t('components.timetable.TimetableCourseBlock.mergedSlots', { count: mergedCount })"
					>
						×{{ mergedCount }}
					</span>
					<span class="shrink-0 rounded bg-white/60 px-1 text-[10px] font-medium">{{ typeLabel }}</span>
				</div>
			</div>
			<p class="mt-0.5 truncate">{{ getUnitCourseTitle(unit) }}</p>
			<div class="mt-auto flex items-end justify-between gap-1 text-[11px] text-gray-800">
				<span class="shrink-0 tabular-nums">{{ timeRange }}</span>
				<span class="truncate" :title="dateRange ?? unit.location">{{ dateRange ?? unit.location }}</span>
			</div>
		</div>
		<button
			v-if="!readOnly"
			type="button"
			class="absolute top-0.5 right-0.5 flex h-5 w-5 cursor-pointer items-center justify-center rounded bg-red-100 text-red-800 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-red-700 hover:text-white focus-visible:outline-2 focus-visible:outline-gray-900 pointer-coarse:opacity-100"
			:aria-label="$t('components.timetable.TimetableCourseBlock.removeFromTimetable')"
			@click="emit('remove')"
			@mousedown.stop
		>
			<IconX class="h-3.5 w-3.5" aria-hidden="true" />
		</button>
	</div>
</template>

<style scoped>
.merged-block {
	/* Subtle pattern to indicate merged blocks */
	background-image: repeating-linear-gradient(45deg, transparent, transparent 3px, rgba(255, 255, 255, 0.25) 3px, rgba(255, 255, 255, 0.25) 6px);
}
</style>
