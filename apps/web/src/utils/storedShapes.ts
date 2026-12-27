import type { SolverConstraints, TimeSelection } from '@kreditozrouti/types'
import type { StorageKey } from '@web/constants/storage.ts'
import type {
	ColorScheme,
	CourseUnitType,
	PersistedFeedbackState,
	PersistedScheduleSlotsState,
	PersistedTimetableState,
	PersistedUIState,
	PersistedWizardState,
	SavedScheduleSlot,
	SelectedCourseUnit,
	SelectedStudyPlan,
	ViewMode
} from '@web/types'
import { STORAGE_KEYS } from '@web/constants/storage.ts'
import { DAYS_ORDER } from '@web/constants/timetable'
import { migrateLegacyDay, parseDateString } from '@web/utils/day'
import { defaultFeedbackState } from '@web/utils/feedback'

/** Reads a parsed value, calls `damaged` for every part it has to leave out, and returns null when nothing is left. */
type Read<T> = (value: unknown, damaged: () => void) => T | null

const UNIT_TYPES: readonly unknown[] = ['lecture', 'exercise', 'seminar'] satisfies CourseUnitType[]
const VIEW_MODES: readonly unknown[] = ['list', 'timetable', 'optimizer'] satisfies ViewMode[]
const COLOR_SCHEMES: readonly unknown[] = ['light', 'dark', 'system'] satisfies ColorScheme[]
const SEMESTERS: readonly unknown[] = ['ZS', 'LS']

function asObject(value: unknown): Record<string, unknown> | null {
	return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isMinute = (value: unknown): value is number => isNumber(value) && value >= 0 && value <= 1440
const isDay = (value: unknown) => (DAYS_ORDER as readonly unknown[]).includes(value)
const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
const numberOrNull = (value: unknown) => (isNumber(value) ? value : null)
const textOrNull = (value: unknown) => text(value) ?? null

/** Items of a list that `read` accepts. Anything else than a list counts as damaged, a missing one does not. */
function readList<T>(value: unknown, damaged: () => void, read: Read<T>): T[] {
	if (value === undefined || value === null) return []
	if (!Array.isArray(value)) {
		damaged()
		return []
	}
	return value.flatMap(item => {
		const result = read(item, damaged)
		if (result === null) damaged()
		return result === null ? [] : [result]
	})
}

const readText: Read<string> = value => text(value) ?? null

const readUnit: Read<SelectedCourseUnit> = value => {
	const unit = asObject(value)
	if (!unit || !isNumber(unit.courseId) || !isNumber(unit.unitId) || !isNumber(unit.slotId)) return null
	if (typeof unit.courseIdent !== 'string' || !UNIT_TYPES.includes(unit.unitType)) return null

	const day = migrateLegacyDay(text(unit.day))
	const date = text(unit.date)
	if ((day && !isDay(day)) || (date && !parseDateString(date))) return null
	// InSIS lists a few classes without a time, and they are stored with a null.
	const isUntimed = unit.timeFrom === null && unit.timeTo === null
	if (!isUntimed && !(isMinute(unit.timeFrom) && isMinute(unit.timeTo) && unit.timeFrom < unit.timeTo)) return null

	const period = asObject(unit.period)
	const title = text(unit.courseTitle) ?? ''
	return {
		courseId: unit.courseId,
		courseIdent: unit.courseIdent,
		courseTitle: title,
		courseTitleCs: text(unit.courseTitleCs) ?? title,
		courseTitleEn: text(unit.courseTitleEn) ?? title,
		unitId: unit.unitId,
		unitType: unit.unitType as CourseUnitType,
		slotId: unit.slotId,
		day,
		date,
		weeks: unit.weeks === 'odd' || unit.weeks === 'even' ? unit.weeks : undefined,
		timeFrom: unit.timeFrom as number,
		timeTo: unit.timeTo as number,
		location: text(unit.location),
		lecturer: text(unit.lecturer),
		ects: isNumber(unit.ects) ? unit.ects : undefined,
		snapshotAvailableTypes: Array.isArray(unit.snapshotAvailableTypes)
			? unit.snapshotAvailableTypes.filter((type): type is CourseUnitType => UNIT_TYPES.includes(type))
			: undefined,
		period:
			period && isNumber(period.year) && SEMESTERS.includes(period.semester)
				? { year: period.year, semester: period.semester as NonNullable<SelectedCourseUnit['period']>['semester'] }
				: undefined
	}
}

/** Classes from outside the browser, such as a shared link. They are checked like stored ones. */
export function readUnits(value: unknown): { units: SelectedCourseUnit[]; isDamaged: boolean } {
	let isDamaged = false
	const units = readList(value, () => (isDamaged = true), readUnit)
	return { units, isDamaged }
}

const readTimetable: Read<PersistedTimetableState> = (value, damaged) => {
	const state = asObject(value)
	return state && 'selectedUnits' in state ? { selectedUnits: readList(state.selectedUnits, damaged, readUnit) } : null
}

const readSlot: Read<SavedScheduleSlot> = (value, damaged) => {
	const slot = asObject(value)
	if (!slot || typeof slot.id !== 'string' || typeof slot.name !== 'string' || !Array.isArray(slot.units)) return null
	return {
		id: slot.id,
		name: slot.name,
		units: readList(slot.units, damaged, readUnit),
		createdAt: numberOrNull(slot.createdAt) ?? 0,
		updatedAt: numberOrNull(slot.updatedAt) ?? 0
	}
}

const readScheduleSlots: Read<PersistedScheduleSlotsState> = (value, damaged) => {
	const state = asObject(value)
	if (!state || !('slots' in state)) return null
	const slots = readList(state.slots, damaged, readSlot)
	return { slots, activeSlotId: slots.find(slot => slot.id === state.activeSlotId)?.id ?? null }
}

const readStudyPlan: Read<SelectedStudyPlan> = value => {
	const plan = asObject(value)
	if (!plan || !isNumber(plan.id)) return null
	return {
		id: plan.id,
		ident: textOrNull(plan.ident),
		title: textOrNull(plan.title),
		year: numberOrNull(plan.year),
		semester: SEMESTERS.includes(plan.semester) ? (plan.semester as SelectedStudyPlan['semester']) : null
	}
}

const readWizard: Read<PersistedWizardState> = (value, damaged) => {
	const state = asObject(value)
	if (!state) return null

	const plans = readList(state.selectedStudyPlans, damaged, readStudyPlan)
	// Until specializations could be added, one plan was stored in fields of its own.
	const onlyPlan = readStudyPlan({ id: state.studyPlanId, ident: state.studyPlanIdent, title: state.studyPlanTitle }, damaged)
	const selectedStudyPlans = plans.length === 0 && onlyPlan ? [onlyPlan] : plans
	return {
		facultyId: textOrNull(state.facultyId),
		year: numberOrNull(state.year),
		semester: SEMESTERS.includes(state.semester) ? (state.semester as PersistedWizardState['semester']) : 'ZS',
		selectedStudyPlans,
		completedCourseIdents: [...new Set(readList(state.completedCourseIdents, damaged, readText))],
		// Without a plan the course list would be empty and offer no way back here.
		completed: state.completed === true && selectedStudyPlans.length > 0,
		currentStep: [1, 2, 3, 4].includes(state.currentStep as number) ? (state.currentStep as number) : undefined
	}
}

const readUI: Read<PersistedUIState> = value => {
	const state = asObject(value)
	if (!state) return null
	return {
		viewMode: VIEW_MODES.includes(state.viewMode) ? (state.viewMode as ViewMode) : 'list',
		colorScheme: COLOR_SCHEMES.includes(state.colorScheme) ? (state.colorScheme as ColorScheme) : 'system'
	}
}

const readTimeWindow: Read<TimeSelection> = value => {
	const time = asObject(value)
	return time && isDay(time.day) && isMinute(time.time_from) && isMinute(time.time_to) ? (time as unknown as TimeSelection) : null
}

const readConstraints: Read<SolverConstraints> = (value, damaged) => {
	const state = asObject(value)
	if (!state) return null
	const optionalNumber = (field: unknown) => (isNumber(field) ? field : undefined)
	const optionalList = <T>(field: unknown, read: Read<T>) => (field === undefined ? undefined : readList(field, damaged, read))
	return {
		credit_min: optionalNumber(state.credit_min),
		credit_max: optionalNumber(state.credit_max),
		blackout_windows: optionalList(state.blackout_windows, readTimeWindow),
		preferred_days: optionalList(state.preferred_days, day => (isDay(day) ? (day as NonNullable<SolverConstraints['preferred_days']>[number]) : null)),
		max_consecutive_minutes: optionalNumber(state.max_consecutive_minutes)
	}
}

const readBasket: Read<number[]> = (value, damaged) => readList(value, damaged, id => (Number.isInteger(id) ? (id as number) : null))

const readFeedback: Read<PersistedFeedbackState> = (value, damaged) => {
	const state = asObject(value)
	if (!state) return null
	return {
		...defaultFeedbackState(),
		submitted: state.submitted === true,
		dismissedAt: numberOrNull(state.dismissedAt),
		visitDays: readList(state.visitDays, damaged, readText)
	}
}

const READERS: Partial<Record<StorageKey, Read<unknown>>> = {
	[STORAGE_KEYS.TIMETABLE]: readTimetable,
	[STORAGE_KEYS.SCHEDULE_SLOTS]: readScheduleSlots,
	[STORAGE_KEYS.WIZARD]: readWizard,
	[STORAGE_KEYS.UI]: readUI,
	[STORAGE_KEYS.OPTIMIZER_CONSTRAINTS]: readConstraints,
	[STORAGE_KEYS.OPTIMIZER_BASKET]: readBasket,
	[STORAGE_KEYS.FEEDBACK]: readFeedback
}

/** What of a stored value can be used. The value may come from any older version, from a failed write or from a person. */
export function readStored(key: StorageKey, value: unknown): { state: unknown; isDamaged: boolean } {
	let isDamaged = false
	const state = READERS[key]?.(value, () => (isDamaged = true)) ?? null
	return { state, isDamaged: isDamaged || state === null }
}
