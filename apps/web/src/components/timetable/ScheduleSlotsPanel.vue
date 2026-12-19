<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTimetableUndo } from '@web/composables'
import { useScheduleSlotsStore } from '@web/stores/schedule-slots.store'
import { useTimetableStore } from '@web/stores/timetable.store'
import CalendarPlus from '~icons/lucide/calendar-plus'
import IconInfo from '~icons/lucide/info'
import Layers2 from '~icons/lucide/layers-2'
import IconPencil from '~icons/lucide/pencil'
import IconTrash from '~icons/lucide/trash-2'

const { t } = useI18n()
const { withUndo } = useTimetableUndo()
const slotsStore = useScheduleSlotsStore()
const timetableStore = useTimetableStore()

/** Which name is being typed: a new schedule, or the open one. */
const naming = ref<'new' | 'rename' | null>(null)
const draftName = ref('')
const nameInput = ref<HTMLInputElement | null>(null)

async function startNaming(kind: 'new' | 'rename') {
	naming.value = kind
	draftName.value = kind === 'rename' ? (slotsStore.activeSlot?.name ?? '') : ''
	await nextTick()
	nameInput.value?.focus()
	nameInput.value?.select()
}

function finishNaming() {
	const kind = naming.value
	const name = draftName.value.trim()
	naming.value = null
	if (!kind || !name) return

	if (kind === 'rename') {
		if (slotsStore.activeSlotId) slotsStore.renameSlot(slotsStore.activeSlotId, name)
	} else if (slotsStore.activeSlotId) {
		slotsStore.duplicateSlot(slotsStore.activeSlotId, name)
	} else {
		slotsStore.saveCurrentAsSlot(name, timetableStore.selectedUnits)
	}
}

function openSchedule(slotId: string, name: string) {
	if (slotsStore.activeSlotId === slotId) return
	// A saved schedule keeps itself up to date. Only a timetable that was never saved can be lost here.
	if (!slotsStore.activeSlotId && timetableStore.selectedUnits.length > 0) {
		withUndo(t('components.timetable.SchedulePicker.opened', { name }), () => slotsStore.loadSlot(slotId))
	} else {
		slotsStore.loadSlot(slotId)
	}
}

function deleteActive() {
	const slot = slotsStore.activeSlot
	if (!slot) return
	withUndo(t('components.timetable.SchedulePicker.deleted', { name: slot.name }), () => slotsStore.deleteSlot(slot.id))
}

function startNewSchedule() {
	slotsStore.clearActiveSlot()
	timetableStore.clearAll()
}
</script>

<template>
	<section class="mb-4 flex flex-col gap-2" :aria-label="t('components.timetable.SchedulePicker.title')">
		<div class="flex flex-wrap items-center gap-2 border-b border-(--insis-border) pb-2">
			<div class="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5">
				<span v-if="!slotsStore.activeSlotId" class="insis-chip insis-chip-active" aria-current="true">
					{{ t('components.timetable.SchedulePicker.workingCopy') }}
				</span>
				<button
					v-for="slot in slotsStore.slots"
					:key="slot.id"
					type="button"
					:class="['insis-chip max-w-48', slotsStore.activeSlotId === slot.id && 'insis-chip-active']"
					:aria-current="slotsStore.activeSlotId === slot.id || undefined"
					:title="slot.name"
					@click="openSchedule(slot.id, slot.name)"
				>
					<span class="truncate">{{ slot.name }}</span>
				</button>
			</div>

			<form v-if="naming" class="flex items-center gap-1" @submit.prevent="finishNaming">
				<input
					ref="nameInput"
					v-model="draftName"
					type="text"
					maxlength="60"
					class="insis-input w-44"
					:placeholder="t('components.timetable.SchedulePicker.saveSchedulePlaceholder')"
					:aria-label="t('components.timetable.SchedulePicker.saveSchedulePlaceholder')"
					@keydown.esc.prevent="naming = null"
				/>
				<button type="submit" class="insis-btn insis-btn-primary" :disabled="!draftName.trim()">{{ t('common.save') }}</button>
				<button type="button" class="insis-btn insis-btn-secondary" @click="naming = null">{{ t('common.cancel') }}</button>
			</form>
			<div v-else class="flex shrink-0 flex-wrap items-center gap-1">
				<template v-if="slotsStore.activeSlot">
					<button
						type="button"
						class="insis-icon-btn"
						:aria-label="t('components.timetable.SchedulePicker.rename', { name: slotsStore.activeSlot.name })"
						:title="t('components.timetable.SchedulePicker.rename', { name: slotsStore.activeSlot.name })"
						@click="startNaming('rename')"
					>
						<IconPencil class="h-4 w-4" aria-hidden="true" />
					</button>
					<button
						type="button"
						class="insis-icon-btn"
						:aria-label="t('components.timetable.SchedulePicker.delete', { name: slotsStore.activeSlot.name })"
						:title="t('components.timetable.SchedulePicker.delete', { name: slotsStore.activeSlot.name })"
						@click="deleteActive"
					>
						<IconTrash class="h-4 w-4" aria-hidden="true" />
					</button>
					<button type="button" class="insis-btn insis-btn-secondary" @click="startNewSchedule">
						<CalendarPlus class="h-3.5 w-3.5" aria-hidden="true" />
						{{ t('components.timetable.SchedulePicker.newSchedule') }}
					</button>
				</template>
				<button
					type="button"
					class="insis-btn insis-btn-secondary"
					:disabled="!slotsStore.canSaveMoreSlots || timetableStore.selectedUnits.length === 0"
					:title="slotsStore.canSaveMoreSlots ? undefined : t('components.timetable.SchedulePicker.maxSlotsReached')"
					@click="startNaming('new')"
				>
					<Layers2 class="h-3.5 w-3.5" aria-hidden="true" />
					{{
						slotsStore.activeSlotId
							? t('components.timetable.SchedulePicker.newFromCurrent')
							: t('components.timetable.SchedulePicker.saveCurrentSchedule')
					}}
				</button>
			</div>
		</div>

		<p v-if="slotsStore.slots.length === 0" class="flex items-center gap-2 text-xs text-(--insis-text-2)">
			<IconInfo class="h-3.5 w-3.5 shrink-0 text-(--insis-link)" aria-hidden="true" />
			{{ t('components.timetable.SchedulePicker.emptyHint') }}
		</p>
	</section>
</template>
