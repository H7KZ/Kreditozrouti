import type { CourseUnitType } from '@kreditozrouti/types'

/** Unit type from an InSIS slot label in Czech or English. An unknown label counts as a lecture. */
export function getSlotType(slot: { type?: string | null }): CourseUnitType {
	const slotType = slot.type?.toLowerCase() ?? ''
	if (slotType.includes('přednáška') || slotType.includes('lecture')) return 'lecture'
	if (slotType.includes('cvičení') || slotType.includes('exercise')) return 'exercise'
	if (slotType.includes('seminář') || slotType.includes('seminar')) return 'seminar'
	return 'lecture'
}
