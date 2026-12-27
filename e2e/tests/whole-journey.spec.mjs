import { readFile } from 'node:fs/promises'
import { choosePlan, creditsOf, expect, storedTimetable, test, weekdayOf } from './support.mjs'

const WANTED = ['4IT107', '4IT108', '4MM107']

const twoDigits = number => String(number).padStart(2, '0')
const clock = minutes => `${twoDigits(Math.floor(minutes / 60))}${twoDigits(minutes % 60)}`
const CALENDAR_DAYS = { monday: 'MO', tuesday: 'TU', wednesday: 'WE', thursday: 'TH', friday: 'FR', saturday: 'SA', sunday: 'SU' }

test('a student goes from the start page to a timetable that is shared and in the calendar', async ({ page, anotherVisitor }) => {
	await page.goto('/')
	await choosePlan(page, /B-AIN(?!\d)/)

	await page
		.getByRole('button', { name: /^Optimalizátor/ })
		.first()
		.click()
	const search = page.getByPlaceholder('Hledat podle kódu nebo názvu…')
	for (const ident of WANTED) {
		await search.fill(ident)
		await page
			.getByRole('main')
			.getByRole('button', { name: new RegExp(ident) })
			.first()
			.click()
	}
	await page.getByRole('button', { name: 'Vygenerovat rozvrhy' }).click()
	await expect(page.getByRole('heading', { name: 'Když jeden předmět vypustíš' })).toBeVisible()
	await page.getByRole('button', { name: /^Varianta 1/ }).click()
	await page.getByRole('dialog').getByRole('button', { name: 'Použít tento rozvrh' }).click()
	await expect(page.getByRole('dialog')).toBeHidden()

	const units = await storedTimetable(page)
	expect([...new Set(units.map(unit => unit.courseIdent))].sort()).toEqual(WANTED)
	expect(creditsOf(units)).toBe(20)

	await page
		.getByRole('button', { name: /^Můj rozvrh/ })
		.first()
		.click()
	const created = page.waitForResponse(response => response.url().endsWith('/api/share') && response.request().method() === 'POST')
	await page.getByRole('button', { name: 'Sdílet rozvrh' }).click()
	const { id } = await (await created).json()
	const friend = await anotherVisitor()
	await friend.goto(`/s/${id}`)
	await expect(friend.getByRole('heading', { level: 1, name: 'Sdílený rozvrh' })).toBeVisible()
	await expect(friend.getByRole('main')).toContainText('3 předměty')
	for (const ident of WANTED) await expect(friend.getByRole('main')).toContainText(ident)

	await page.getByRole('button', { name: 'Exportovat do kalendáře' }).click()
	const downloaded = page.waitForEvent('download')
	await page
		.getByRole('dialog', { name: 'Exportovat rozvrh do kalendáře' })
		.getByRole('button', { name: /Stáhnout/ })
		.click()
	const calendar = await readFile(await (await downloaded).path(), 'utf8')

	// Every chosen class is there, on its weekday and at its time.
	const events = calendar.replaceAll('\r\n ', '').split('BEGIN:VEVENT').slice(1)
	for (const unit of units.filter(({ timeFrom }) => timeFrom !== null)) {
		const from = new RegExp(`DTSTART[^:]*:\\d{8}T${clock(unit.timeFrom)}00`)
		const to = new RegExp(`DTEND[^:]*:\\d{8}T${clock(unit.timeTo)}00`)
		const day = unit.date ? unit.date.split('.').reverse().map(twoDigits).join('') : `BYDAY=${CALENDAR_DAYS[weekdayOf(unit)]}`
		const found = events.some(event => event.includes(unit.courseIdent) && from.test(event) && to.test(event) && event.includes(day))
		expect(found, `${unit.courseIdent} ${unit.day ?? unit.date} ${clock(unit.timeFrom)}`).toBe(true)
	}
})
