import type { Period, SelectedCourseUnit } from '@web/types'
import type { ICalCourseConfig } from '@web/utils/ical'
import analytics from '@web/analytics'
import { createICalLink } from '@web/services'
import { generateIcal } from '@web/utils/ical'

/**
 * Usual teaching weeks of a semester, offered as the default in the export dialog where the student can correct them.
 * The semester has to be the one of the courses: the entry year of the study plan says nothing about it.
 */
export function getDefaultSemesterDates({ semester, year }: Period): { start: string; end: string } {
	return semester === 'ZS' ? { start: `${year}-09-21`, end: `${year}-12-18` } : { start: `${year + 1}-02-16`, end: `${year + 1}-05-17` }
}

// webcal:// uses same host/path as the HTTP API, just a different scheme
const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? ''
const WEBCAL_BASE = API_BASE.replace(/^https?:\/\//, 'webcal://')

export function useICalExport() {
	function exportIcal(units: SelectedCourseUnit[], configs: ICalCourseConfig[], semesterStart: string, semesterEnd: string): void {
		if (units.length === 0) return

		const icsContent = generateIcal(units, configs, new Date(semesterStart), new Date(semesterEnd))
		const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' })
		const url = URL.createObjectURL(blob)
		const a = document.createElement('a')
		a.href = url
		a.download = 'rozvrh-kreditozrouti.ics'
		document.body.appendChild(a)
		a.click()
		document.body.removeChild(a)
		URL.revokeObjectURL(url)

		analytics.track('ical_exported', { unit_count: units.length })
	}

	async function generateWebcalLink(units: SelectedCourseUnit[], configs: ICalCourseConfig[], semesterStart: string, semesterEnd: string): Promise<string> {
		const { id } = await createICalLink({ units, configs, semesterStart, semesterEnd })
		return `${WEBCAL_BASE}/ical/${id}`
	}

	return { exportIcal, generateWebcalLink }
}
