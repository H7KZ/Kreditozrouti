<script setup lang="ts">
import type { Day, SelectedCourseUnitDTO } from '@kreditozrouti/types'
import { computed } from 'vue'
import { WEEKDAYS } from '@web/constants/timetable'

const props = defineProps<{
	units: SelectedCourseUnitDTO[]
	highlightUnitIds?: number[]
}>()

const TIME_START = 7 * 60 // 07:00
const TIME_RANGE = 14 * 60 // 07:00-21:00 span

function unitsByDay(day: Day): SelectedCourseUnitDTO[] {
	return props.units.filter(u => u.day === day)
}

const activeWeekdays = computed(() => WEEKDAYS.filter(day => props.units.some(u => u.day === day)))

function blockStyle(unit: SelectedCourseUnitDTO): Record<string, string> {
	const left = ((unit.timeFrom - TIME_START) / TIME_RANGE) * 100
	const width = ((unit.timeTo - unit.timeFrom) / TIME_RANGE) * 100
	return {
		left: `${Math.max(0, left)}%`,
		width: `${Math.max(1, width)}%`
	}
}
</script>

<template>
	<div class="flex flex-col gap-0.5 py-1 select-none">
		<div v-for="day in activeWeekdays" :key="day" class="flex items-center gap-1.5">
			<span class="w-5 shrink-0 text-[11px] font-medium text-(--insis-text-2)">
				{{ $t(`daysShort.${day}`) }}
			</span>
			<div class="relative h-2.5 flex-1 overflow-hidden rounded-sm bg-(--insis-surface-2)">
				<div
					v-for="unit in unitsByDay(day)"
					:key="unit.unitId"
					class="absolute top-0 h-full rounded-sm"
					:class="highlightUnitIds?.includes(unit.unitId) ? 'bg-(--insis-warning)' : 'bg-(--insis-blue)'"
					:style="blockStyle(unit)"
				/>
			</div>
		</div>
	</div>
</template>
