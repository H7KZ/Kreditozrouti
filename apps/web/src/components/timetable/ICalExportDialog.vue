<script setup lang="ts">
import type { SelectedCourseUnit } from '@web/types'
import type { ICalCourseConfig } from '@web/utils/ical'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { getDefaultSemesterDates, useCourseLabels, useICalExport } from '@web/composables'
import { useFiltersStore } from '@web/stores'
import { getUpcomingPeriod } from '@kreditozrouti/core/domain/period'
import AppDialog from '@web/components/common/AppDialog.vue'
import IconCalendarDown from '~icons/lucide/calendar-arrow-down'
import IconLink from '~icons/lucide/link'
import IconCheck from '~icons/lucide/check'

// Props & emits

interface Props {
	modelValue: boolean
	units: SelectedCourseUnit[]
}

interface Emits {
	(e: 'update:modelValue', value: boolean): void
}

const props = defineProps<Props>()
const emit = defineEmits<Emits>()

// i18n & stores

const { t, locale } = useI18n()
const { getDayLabel } = useCourseLabels()
const filtersStore = useFiltersStore()
const { exportIcal, generateWebcalLink } = useICalExport()

// Semester date range state

const defaults = computed(() => getDefaultSemesterDates(props.units.find(u => u.period)?.period ?? filtersStore.period ?? getUpcomingPeriod()))
const isRangeValid = computed(() => semesterStart.value !== '' && semesterStart.value < semesterEnd.value)

const semesterStart = ref(defaults.value.start)
const semesterEnd = ref(defaults.value.end)

// Per-slot row state

interface SlotRow extends ICalCourseConfig {
	label: string
}

const rows = ref<SlotRow[]>([])

function minutesToTime(m: number): string {
	return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

function initRows() {
	semesterStart.value = defaults.value.start
	semesterEnd.value = defaults.value.end
	webcalUrl.value = null

	rows.value = props.units.map(unit => {
		const courseTitle = `${unit.courseIdent} ${locale.value === 'en' ? unit.courseTitleEn || unit.courseTitle : unit.courseTitleCs || unit.courseTitle}`
		const when = unit.day ? `${getDayLabel(unit.day)} ${minutesToTime(unit.timeFrom)}` : (unit.date ?? '')
		return {
			slotId: unit.slotId,
			label: `${unit.courseIdent} · ${t(`unitTypes.${unit.unitType}`)} · ${when}`,
			title: courseTitle,
			location: unit.location ?? '',
			description: unit.lecturer ?? ''
		}
	})
}

watch(
	() => props.modelValue,
	open => {
		if (open) initRows()
	}
)

// Actions

function close() {
	emit('update:modelValue', false)
}

function handleDownload() {
	exportIcal(props.units, rows.value, semesterStart.value, semesterEnd.value)
	close()
}

// Webcal link state
const webcalUrl = ref<string | null>(null)
const webcalLoading = ref(false)
const webcalCopied = ref(false)

async function handleCopyLink() {
	webcalLoading.value = true
	webcalUrl.value = null
	try {
		const url = await generateWebcalLink(props.units, rows.value, semesterStart.value, semesterEnd.value)
		// Shown as well, because a browser may refuse the clipboard once the request has taken a while.
		webcalUrl.value = url
		await navigator.clipboard.writeText(url)
		webcalCopied.value = true
		setTimeout(() => {
			webcalCopied.value = false
		}, 2000)
	} catch {
		// A failed request already raised an alert; a refused clipboard leaves the link on screen to copy by hand.
	} finally {
		webcalLoading.value = false
	}
}
</script>

<template>
	<AppDialog
		:open="modelValue"
		:title="t('components.timetable.ICalExportDialog.title')"
		:description="t('components.timetable.ICalExportDialog.description')"
		size="lg"
		@update:open="value => emit('update:modelValue', value)"
	>
		<p v-if="units.length === 0" class="text-sm text-(--insis-text-2)">{{ t('components.timetable.ICalExportDialog.noUnits') }}</p>

		<div v-else class="space-y-4">
			<fieldset>
				<legend class="mb-2 text-sm font-medium text-(--insis-text)">{{ t('components.timetable.ICalExportDialog.semesterRange') }}</legend>
				<div class="grid grid-cols-2 gap-3">
					<label class="text-xs text-(--insis-text-2)">
						{{ t('components.timetable.ICalExportDialog.semesterStart') }}
						<input v-model="semesterStart" type="date" class="insis-input mt-1" :max="semesterEnd" />
					</label>
					<label class="text-xs text-(--insis-text-2)">
						{{ t('components.timetable.ICalExportDialog.semesterEnd') }}
						<input v-model="semesterEnd" type="date" class="insis-input mt-1" :min="semesterStart" />
					</label>
				</div>
				<p class="mt-2 text-xs text-(--insis-text-3)">{{ t('components.timetable.ICalExportDialog.semesterHint') }}</p>
			</fieldset>

			<details class="rounded border border-(--insis-border)">
				<summary class="cursor-pointer px-3 py-2 text-sm font-medium text-(--insis-text)">
					{{ t('components.timetable.ICalExportDialog.courseCustomization') }}
				</summary>
				<ul class="divide-y divide-(--insis-border-light) border-t border-(--insis-border)">
					<li v-for="row in rows" :key="row.slotId" class="px-3 py-3">
						<p class="mb-2 text-xs font-medium text-(--insis-text-2)">{{ row.label }}</p>
						<div class="grid gap-2 sm:grid-cols-3">
							<label class="text-xs text-(--insis-text-3)">
								{{ t('components.timetable.ICalExportDialog.courseTitle') }}
								<input v-model="row.title" type="text" class="insis-input mt-1" />
							</label>
							<label class="text-xs text-(--insis-text-3)">
								{{ t('components.timetable.ICalExportDialog.courseLocation') }}
								<input v-model="row.location" type="text" class="insis-input mt-1" />
							</label>
							<label class="text-xs text-(--insis-text-3)">
								{{ t('components.timetable.ICalExportDialog.courseDescription') }}
								<input v-model="row.description" type="text" class="insis-input mt-1" />
							</label>
						</div>
					</li>
				</ul>
			</details>

			<div v-if="webcalUrl" class="rounded border border-(--insis-border) bg-(--insis-surface-2) p-3" role="status">
				<p class="mb-2 text-xs text-(--insis-text-2)">{{ t('components.timetable.ICalExportDialog.linkHelp') }}</p>
				<input
					:value="webcalUrl"
					type="text"
					readonly
					class="insis-input font-mono text-xs"
					:aria-label="t('components.timetable.ICalExportDialog.copyLink')"
					@focus="($event.target as HTMLInputElement).select()"
				/>
			</div>
		</div>

		<template v-if="units.length > 0" #footer>
			<button type="button" class="insis-btn insis-btn-secondary justify-center" :disabled="webcalLoading || !isRangeValid" @click="handleCopyLink">
				<IconCheck v-if="webcalCopied" class="h-4 w-4 text-(--insis-success)" aria-hidden="true" />
				<IconLink v-else class="h-4 w-4" aria-hidden="true" />
				{{ webcalCopied ? t('components.timetable.ICalExportDialog.linkCopied') : t('components.timetable.ICalExportDialog.copyLink') }}
			</button>
			<button type="button" class="insis-btn insis-btn-primary justify-center" :disabled="!isRangeValid" @click="handleDownload">
				<IconCalendarDown class="h-4 w-4" aria-hidden="true" />
				{{ t('components.timetable.ICalExportDialog.download') }}
			</button>
		</template>
	</AppDialog>
</template>
