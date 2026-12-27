import { expect, PHONE, PLANS, savedTimetable, storedTimetable, test } from './support.mjs'

const CLASSES = [
	['4SA220', 'tuesday 12:45'],
	['4IT115', 'tuesday 11:00'],
	['4IT115', 'wednesday 16:15']
]

const codesOf = units => [...new Set(units.map(unit => unit.courseIdent))].sort()
const classesOf = units => units.map(unit => unit.unitId).sort()

/** Shares the timetable of the page and returns the address a friend gets. */
async function share(page) {
	const created = page.waitForResponse(response => response.url().endsWith('/api/share') && response.request().method() === 'POST')
	await page.getByRole('button', { name: 'Sdílet rozvrh' }).click()
	const { id } = await (await created).json()
	return `/s/${id}`
}

test('a friend opens a shared timetable on a phone and saves it, without touching the one of the author', async ({
	page,
	remember,
	baseURL,
	anotherVisitor
}) => {
	await remember({ ...(await savedTimetable(PLANS.informatics, CLASSES, baseURL)), 'kreditozrouti:ui': { viewMode: 'timetable' } })
	await page.goto('/courses')
	const address = await share(page)
	const sent = await storedTimetable(page)

	const friend = await anotherVisitor(PHONE)
	await friend.goto(address)
	await expect(friend.getByRole('heading', { level: 1, name: 'Sdílený rozvrh' })).toBeVisible()
	await expect(friend.getByRole('main')).toContainText('2 předměty')
	expect(await storedTimetable(friend)).toEqual([])

	await friend.getByRole('button', { name: 'Uložit do mého rozvrhu' }).tap()
	await expect.poll(async () => codesOf(await storedTimetable(friend))).toEqual(['4IT115', '4SA220'])
	expect(classesOf(await storedTimetable(friend))).toEqual(classesOf(sent))
	expect(classesOf(await storedTimetable(page))).toEqual(classesOf(sent))
})

test('a friend with a timetable of their own keeps it beside the shared one', async ({ page, remember, baseURL, anotherVisitor }) => {
	await remember({ ...(await savedTimetable(PLANS.informatics, CLASSES, baseURL)), 'kreditozrouti:ui': { viewMode: 'timetable' } })
	await page.goto('/courses')
	const address = await share(page)

	const friend = await anotherVisitor()
	const own = await savedTimetable(PLANS.informatics, [['4IT218', 'friday 09:15']], baseURL)
	await friend.addInitScript(values => {
		if (localStorage.getItem('kreditozrouti:timetable')) return
		for (const [key, value] of Object.entries(values)) localStorage.setItem(key, JSON.stringify(value))
	}, own)
	await friend.goto(address)
	await friend.getByRole('button', { name: 'Uložit do mého rozvrhu' }).click()
	await expect.poll(async () => codesOf(await storedTimetable(friend))).toEqual(['4IT115', '4SA220'])
	const saved = await friend.evaluate(() => JSON.parse(localStorage.getItem('kreditozrouti:schedule-slots')).slots)
	expect(saved.map(slot => codesOf(slot.units))).toContainEqual(['4IT218'])
})

test('a link that has expired says what to do', async ({ page }) => {
	await page.goto('/s/nicnicni')
	await expect(page.getByRole('heading', { level: 1, name: 'Odkaz je neplatný nebo vypršel' })).toBeVisible()
	await expect(page.getByRole('link', { name: 'Sestavit vlastní rozvrh' })).toBeVisible()
})
