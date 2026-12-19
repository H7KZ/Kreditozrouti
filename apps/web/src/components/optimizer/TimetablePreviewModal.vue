<script setup lang="ts">
import type { OptimizerCandidateDTO } from '@kreditozrouti/types'
import type { SelectedCourseUnit } from '@web/types'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import AppDialog from '@web/components/common/AppDialog.vue'
import TimetableGrid from '@web/components/timetable/TimetableGrid.vue'

const props = defineProps<{
	candidate: OptimizerCandidateDTO
	currentUnitIds: Set<number>
	title?: string
}>()

const emit = defineEmits<{
	(e: 'apply'): void
	(e: 'close'): void
}>()

const { t } = useI18n()

// Units in this candidate not in the current timetable yet are outlined
const highlightUnitIds = computed(() => props.candidate.units.filter(u => !props.currentUnitIds.has(u.unitId)).map(u => u.unitId))

// Cast SelectedCourseUnitDTO -> SelectedCourseUnit (same shape, compatible)
const units = computed(() => props.candidate.units as unknown as SelectedCourseUnit[])

const score = computed(() => props.candidate.score)
</script>

<template>
	<AppDialog :open="true" :title="title ?? t('components.optimizer.TimetablePreviewModal.title')" size="xl" @update:open="emit('close')">
		<TimetableGrid
			:units="units"
			:highlight-unit-ids="highlightUnitIds"
			:show-share="false"
			:show-export="false"
			:enable-drag="false"
			:enable-course-modal="false"
		/>
		<dl class="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-(--insis-text-3)">
			<div v-if="score.campus_conflicts" class="flex gap-1">
				<dt>{{ t('components.optimizer.TimetablePreviewModal.campusConflicts') }}:</dt>
				<dd class="font-medium text-(--insis-text)">{{ score.campus_conflicts }}</dd>
			</div>
			<div v-if="score.gap_minutes" class="flex gap-1">
				<dt>{{ t('components.optimizer.TimetablePreviewModal.gapMinutes') }}:</dt>
				<dd class="font-medium text-(--insis-text)">{{ score.gap_minutes }} min</dd>
			</div>
			<div v-if="score.off_preferred_days" class="flex gap-1">
				<dt>{{ t('components.optimizer.TimetablePreviewModal.offPreferredDays') }}:</dt>
				<dd class="font-medium text-(--insis-text)">{{ score.off_preferred_days }}</dd>
			</div>
			<div v-if="score.long_study_blocks" class="flex gap-1">
				<dt>{{ t('components.optimizer.TimetablePreviewModal.longStudyBlocks') }}:</dt>
				<dd class="font-medium text-(--insis-text)">{{ score.long_study_blocks }}</dd>
			</div>
		</dl>
		<template #footer>
			<button type="button" class="insis-btn insis-btn-secondary justify-center" @click="emit('close')">{{ t('common.cancel') }}</button>
			<button type="button" class="insis-btn insis-btn-primary justify-center" data-autofocus @click="emit('apply')">
				{{ t('components.optimizer.TimetablePreviewModal.apply') }}
			</button>
		</template>
	</AppDialog>
</template>
