import AxeBuilder from '@axe-core/playwright'
import { test as base, expect } from '@playwright/test'
import { PLANS, searchCourses, storedUnits, wizardOf } from '../tools/lib.mjs'

export { expect, PLANS }

/** A day when the summer semester of the prepared data is being planned. */
const TODAY = new Date('2026-12-28T10:00:00+01:00')

export const PHONE = { viewport: { width: 375, height: 740 }, hasTouch: true }

/** The page loads its font from here. The tests do without it, like a visitor who blocks it. */
const FONTS = ['fonts.googleapis.com', 'fonts.gstatic.com']

/** Sets the date and watches every page of a visitor. Returns the check for the end of the visit. */
async function watchVisitor(context) {
	const outside = []
	const violations = []
	await context.route(
		url => url.protocol.startsWith('http') && url.hostname !== 'localhost',
		route => {
			const { hostname } = new URL(route.request().url())
			if (!FONTS.includes(hostname)) outside.push(hostname)
			return route.abort()
		}
	)
	await context.exposeFunction('reportViolation', violation => void violations.push(violation))
	await context.addInitScript(() =>
		document.addEventListener('securitypolicyviolation', event => window.reportViolation(`${event.violatedDirective}: ${event.blockedURI} ${event.sample}`))
	)
	// It runs on from there: Vue leaves out handlers of an event when the time stands still.
	await context.clock.install({ time: TODAY })
	return () => {
		// The page asks nobody else for anything: no statistics without an address.
		expect(outside, 'requests to other hosts').toEqual([])
		expect(violations, 'violations of the content policy').toEqual([])
	}
}

/** Playwright adds a style of its own for a picture, which it takes of a failed test and of a window that is closed. */
const hasPassed = ({ status, expectedStatus }) => status === expectedStatus

export const test = base.extend({
	context: async ({ context }, use, testInfo) => {
		const check = await watchVisitor(context)
		await use(context)
		if (hasPassed(testInfo)) check()
	},

	/** Opens the site for somebody else, with a browser of their own. */
	anotherVisitor: async ({ browser, baseURL }, use, testInfo) => {
		const visits = []
		await use(async (options = {}) => {
			const context = await browser.newContext({ baseURL, locale: 'cs-CZ', timezoneId: 'Europe/Prague', ...options })
			visits.push({ context, check: await watchVisitor(context) })
			return context.newPage()
		})
		try {
			if (hasPassed(testInfo)) for (const { check } of visits) check()
		} finally {
			for (const { context } of visits) await context.close()
		}
	},

	/** Puts what an earlier visit left in the browser there, before the page opens for the first time. */
	remember: async ({ page }, use) => {
		await use(async entries => {
			await page.addInitScript(values => {
				if (sessionStorage.getItem('prepared')) return
				sessionStorage.setItem('prepared', '1')
				for (const [key, value] of Object.entries(values)) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value))
			}, entries)
		})
	}
})

const minutes = time => time.split(':').reduce((hours, rest) => Number(hours) * 60 + Number(rest))

/**
 * A timetable as an earlier visit stored it. `classes` holds `[course code, 'tuesday 12:45', changes]`; the changes make
 * the stored class differ from the one InSIS has now.
 */
export async function savedTimetable(plan, classes, baseURL) {
	const courses = await searchCourses({ idents: [...new Set(classes.map(([ident]) => ident))] }, baseURL)
	const selectedUnits = classes.flatMap(([ident, when, changes = {}]) => {
		const course = courses.find(({ ident: code }) => code === ident)
		const [day, from] = when.split(' ')
		const unit = course?.units.find(({ slots }) => slots.some(slot => slot.day === day && slot.time_from === minutes(from)))
		if (!unit) throw new Error(`The prepared data have no ${ident} on ${when}`)
		return storedUnits(course, unit).map(stored => ({ ...stored, ...changes }))
	})
	return { 'kreditozrouti:wizard': wizardOf(plan), 'kreditozrouti:timetable': { selectedUnits } }
}

/** Fails on accessibility errors that stop somebody from using the page. */
export async function expectAccessible(page) {
	// Preloading would fetch the stylesheet of the fonts again, which the content policy of the site refuses.
	const { violations } = await new AxeBuilder({ page })
		.options({ preload: false })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze()
	const serious = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')
	expect(serious.map(({ id, nodes }) => `${id}: ${nodes.map(node => node.target.join(' ')).join(', ')}`)).toEqual([])
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** Weekday of a stored class. One that meets on dates has no weekday of its own. */
export function weekdayOf({ day, date }) {
	if (!date) return day
	const [dayOfMonth, month, year] = date.split('.').map(Number)
	return WEEKDAYS[new Date(year, month - 1, dayOfMonth).getDay()]
}

/** The timetable as the browser keeps it, which is what the next visit starts from. */
export const storedTimetable = page => page.evaluate(() => JSON.parse(localStorage.getItem('kreditozrouti:timetable') ?? '{"selectedUnits":[]}').selectedUnits)

export const creditsOf = units => [...new Map(units.map(unit => [unit.courseIdent, unit.ects])).values()].reduce((sum, ects) => sum + ects, 0)

/** Opens and closes a course of the list: a button in the row of the table on a computer, the whole card on a phone. */
export const courseButton = (page, ident) =>
	page
		.getByRole('button', { name: new RegExp(`^(Předmět|Course) ${ident}:`) })
		.filter({ visible: true })
		.first()

export async function openCourse(page, ident) {
	await courseButton(page, ident).click()
	await expect(courseButton(page, ident)).toHaveAttribute('aria-expanded', 'true')
}

export const addButtons = page => page.getByRole('main').getByRole('button', { name: /^(Přidat|Add): / })
export const removeButtons = page => page.getByRole('main').getByRole('button', { name: /^(Odebrat|Remove): / })

/** Goes through the first screen of the site to the list of courses. */
export async function choosePlan(page, plan) {
	await page.getByRole('button', { name: /^FIS / }).click()
	await page.getByRole('button', { name: /^2026 / }).click()
	await page.getByRole('button', { name: plan }).first().click()
	await page
		.getByRole('button', { name: /^Pokračovat/ })
		.last()
		.click()
	await page
		.getByRole('button', { name: /^(Přeskočit|Pokračovat)/ })
		.last()
		.click()
	await expect(page).toHaveURL(/\/courses$/)
}

/** Pairs of stored classes at the same time on the same day. Weeks are left out, so it may name one too many. */
export const clashesOf = units =>
	units.flatMap((a, i) =>
		units
			.slice(i + 1)
			.filter(b => weekdayOf(a) === weekdayOf(b) && (!a.date || !b.date || a.date === b.date) && a.timeFrom < b.timeTo && b.timeFrom < a.timeTo)
			.map(b => `${a.courseIdent} ${b.courseIdent} ${weekdayOf(a)}`)
	)
