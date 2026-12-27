/**
 * Opens the site in a prepared state for looking at it, taking pictures or measuring. Used by the scripts next to it.
 *
 *   import { open } from './lib.mjs'
 *   const s = await open({ state: 'timetable', width: 375, theme: 'dark', lang: 'en' })
 *   await s.page.goto(s.base + '/courses'); await s.shot('courses'); console.log(await s.axe()); await s.close()
 *
 * Requests to any host but localhost and Google Fonts are blocked and listed in `s.blocked`.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { chromium, firefox, webkit } from '@playwright/test'

export const BASE = process.env.BASE_URL ?? 'http://localhost:47170'
export const SHOTS = resolve(process.env.SHOTS_DIR ?? 'e2e/.shots')

const ENGINES = { chromium, firefox, webkit }

export const PLANS = {
	/** Third-year student of applied informatics: 500 scheduled courses, so every list is full. */
	informatics: { facultyId: 'FIS', year: 2024, id: 554, ident: 'B-AIN1', title: 'Aplikovaná informatika' },
	/** First-year student: a short plan of compulsory courses. */
	firstYear: { facultyId: 'FIS', year: 2026, id: 467, ident: 'B-AIN', title: 'Aplikovaná informatika' },
	exchange: { facultyId: 'OZS', year: 2026, id: 862, ident: 'Z-EXC', title: 'Výměnné programy' }
}

const TYPE = { Přednáška: 'lecture', Cvičení: 'exercise', Seminář: 'seminar' }
const typeOf = slot => TYPE[slot.type] ?? slot.type ?? 'lecture'

export async function searchCourses(filter, base = BASE) {
	const response = await fetch(`${base}/api/courses`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ limit: 50, offset: 0, years: [2026], semesters: ['LS'], ...filter })
	})
	if (!response.ok) throw new Error(`courses: ${response.status} ${await response.text()}`)
	return (await response.json()).data
}

const toSelected = (course, unit, slot) => ({
	courseId: course.id,
	courseIdent: course.ident,
	courseTitle: course.title ?? '',
	courseTitleCs: course.title_cs ?? course.title ?? '',
	courseTitleEn: course.title_en ?? course.title ?? '',
	unitId: unit.id,
	unitType: typeOf(slot),
	slotId: slot.id,
	day: slot.day ?? undefined,
	date: slot.date ?? undefined,
	timeFrom: slot.time_from,
	timeTo: slot.time_to,
	location: slot.location ?? undefined,
	lecturer: unit.lecturer ?? undefined,
	ects: course.ects ?? undefined,
	snapshotAvailableTypes: [...new Set(course.units.flatMap(u => u.slots.map(typeOf)))],
	period: { year: course.year, semester: course.semester }
})

/** One class of a course the way the timetable stores it. */
export const storedUnits = (course, unit) => unit.slots.map(slot => toSelected(course, unit, slot))

const clash = (a, b) => a.day && a.day === b.day && a.timeFrom < b.timeTo && b.timeFrom < a.timeTo

/** Picks one unit of each kind for `count` weekly courses. With `clashes`, takes the first unit whether it fits or not. */
export async function buildUnits({ plan = PLANS.informatics, count = 6, clashes = false, incomplete = false, filter = {} } = {}, base = BASE) {
	const courses = await searchCourses({ study_plan_ids: [plan.id], ...filter }, base)
	const chosen = []
	let taken = 0
	for (const course of courses) {
		if (taken >= count) break
		const kinds = [...new Set(course.units.flatMap(u => u.slots.map(typeOf)))]
		if (kinds.length === 0) continue
		const picked = []
		for (const kind of kinds) {
			const unit = course.units.find(u => {
				if (u.slots.length === 0 || !u.slots.every(s => s.day && s.time_from != null && typeOf(s) === kind)) return false
				const rows = u.slots.map(s => toSelected(course, u, s))
				return clashes || !rows.some(row => [...chosen, ...picked].some(other => clash(row, other)))
			})
			if (unit) picked.push(...unit.slots.map(s => toSelected(course, unit, s)))
		}
		if (new Set(picked.map(p => p.unitType)).size !== kinds.length) continue
		chosen.push(...(incomplete && taken === 0 && kinds.length > 1 ? picked.slice(0, 1) : picked))
		taken++
	}
	return chosen
}

/** The wizard as finished with one plan. */
export const wizardOf = (plan, completedCourseIdents = []) => ({
	facultyId: plan.facultyId,
	year: plan.year,
	semester: 'ZS',
	studyPlanId: plan.id,
	studyPlanIdent: plan.ident,
	studyPlanTitle: plan.title,
	selectedStudyPlans: [{ id: plan.id, ident: plan.ident, title: plan.title, year: plan.year, semester: 'ZS' }],
	completedCourseIdents,
	completed: true,
	currentStep: 4
})

/** What the browser remembers in each prepared state, by storage key. */
export async function storageFor(state, base = BASE) {
	const seen = { 'kreditozrouti:guide-seen': '1' }
	const save = (name, units) => ({ id: `slot-${name}`, name, units, createdAt: 1_760_000_000_000, updatedAt: 1_760_000_000_000 })
	switch (state) {
		case 'new':
			return {}
		case 'seen':
			return seen
		case 'planned':
			return { ...seen, 'kreditozrouti:wizard': wizardOf(PLANS.informatics) }
		case 'first-year':
			return { ...seen, 'kreditozrouti:wizard': wizardOf(PLANS.firstYear) }
		case 'exchange':
			return { ...seen, 'kreditozrouti:wizard': wizardOf(PLANS.exchange) }
		case 'timetable':
			return { ...seen, 'kreditozrouti:wizard': wizardOf(PLANS.informatics), 'kreditozrouti:timetable': { selectedUnits: await buildUnits({}, base) } }
		case 'clashing':
			return {
				...seen,
				'kreditozrouti:wizard': wizardOf(PLANS.informatics),
				'kreditozrouti:timetable': { selectedUnits: await buildUnits({ count: 9, clashes: true, incomplete: true }, base) }
			}
		case 'full-slots': {
			const units = await buildUnits({}, base)
			const names = ['Hlavní plán', 'Bez pátku', 'Jen Žižkov', 'S jazykem navíc', 'Záloha s dlouhým názvem rozvrhu']
			return {
				...seen,
				'kreditozrouti:wizard': wizardOf(PLANS.informatics),
				'kreditozrouti:timetable': { selectedUnits: units },
				'kreditozrouti:schedule-slots': { slots: names.map((name, i) => save(name, units.slice(0, units.length - i))), activeSlotId: null }
			}
		}
		case 'last-semester': {
			const units = (await buildUnits({}, base)).map(unit => ({ ...unit, period: { year: 2025, semester: 'LS' } }))
			return { ...seen, 'kreditozrouti:wizard': wizardOf(PLANS.informatics), 'kreditozrouti:timetable': { selectedUnits: units } }
		}
		default:
			throw new Error(`Unknown state ${state}`)
	}
}

export async function open({
	state = 'new',
	view,
	width = 1280,
	height,
	theme = 'light',
	lang = 'cs',
	engine = 'chromium',
	browserLang,
	base = BASE,
	storage = {},
	...contextOptions
} = {}) {
	const browser = await ENGINES[engine].launch()
	const phone = width < 700
	const context = await browser.newContext({
		viewport: { width, height: height ?? (phone ? 740 : width < 1100 ? 1024 : 800) },
		deviceScaleFactor: phone ? 2 : 1,
		hasTouch: phone,
		...(engine === 'firefox' ? {} : { isMobile: phone }),
		colorScheme: theme,
		locale: browserLang ?? (lang === 'cs' ? 'cs-CZ' : 'en-GB'),
		timezoneId: 'Europe/Prague',
		...contextOptions
	})

	const blocked = []
	await context.route(
		url => !['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol.startsWith('http'),
		route => {
			blocked.push(route.request().url())
			return route.abort()
		}
	)

	const remembered = {
		...(await storageFor(state, base)),
		locale: lang,
		...(view ? { 'kreditozrouti:ui': { viewMode: view, colorScheme: 'system' } } : {}),
		...storage
	}
	await context.addInitScript(entries => {
		if (sessionStorage.getItem('prepared')) return
		sessionStorage.setItem('prepared', '1')
		for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value))
	}, remembered)

	const page = await context.newPage()
	const problems = []
	page.on('console', message => message.type() === 'error' && problems.push(message.text()))
	page.on('pageerror', error => problems.push(String(error)))

	mkdirSync(SHOTS, { recursive: true })
	return {
		browser,
		context,
		page,
		base,
		blocked,
		problems,
		/** Saves a picture named after the state, size, theme and language, and returns its path. */
		async shot(name, options = {}) {
			const path = join(SHOTS, `${name}-${width}-${theme}-${lang}.png`)
			await page.screenshot({ path, ...options })
			return path
		},
		/** Accessibility errors as `impact rule: count, first element`. */
		async axe() {
			const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
			return violations.map(
				v => `${v.impact} ${v.id}: ${v.nodes.length}x, ${v.nodes[0].target.join(' ')} | ${v.nodes[0].failureSummary?.split('\n')[1]?.trim() ?? ''}`
			)
		},
		/** Visible controls smaller than `min` CSS pixels in either direction. */
		smallTargets(min = 24) {
			return page.evaluate(limit => {
				const found = []
				for (const element of document.querySelectorAll('button, a[href], input, select, [role="button"], [role="checkbox"], [tabindex="0"]')) {
					const { width: w, height: h, top, left } = element.getBoundingClientRect()
					if (w === 0 || h === 0 || (w >= limit && h >= limit)) continue
					const name = (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 40)
					found.push(`${Math.round(w)}x${Math.round(h)} ${element.tagName.toLowerCase()} "${name}" @${Math.round(left)},${Math.round(top)}`)
				}
				return found
			}, min)
		},
		close: () => browser.close()
	}
}
