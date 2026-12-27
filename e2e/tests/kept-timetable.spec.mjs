import { expect, PLANS, savedTimetable, storedTimetable, test } from './support.mjs'

const CLASSES = [
	['4SA220', 'tuesday 12:45'],
	['4IT115', 'tuesday 11:00']
]
const TIMETABLE = 'kreditozrouti:timetable'

const inTimetable = { 'kreditozrouti:ui': { viewMode: 'timetable' } }
const stored = (page, key) => page.evaluate(name => localStorage.getItem(name), key)
const codesOf = units => units.map(unit => unit.courseIdent).sort()

/** The notice above the page, which stays there until somebody closes it. */
const notice = (page, text) => page.getByText(text).first()

test('a timetable stored by the first released version opens without a word', async ({ page, remember, baseURL }) => {
	const saved = await savedTimetable(PLANS.informatics, CLASSES, baseURL)
	const [first, second] = saved[TIMETABLE].selectedUnits
	// That version knew neither the semester of a class nor its English name.
	const old = [first, second].map(({ period: _period, courseTitleEn: _english, ...unit }) => unit)
	const slots = [{ id: 'slot-1', name: 'Hlavní', units: old, createdAt: 1_760_000_000_000, updatedAt: 1_760_000_000_000 }]
	await remember({ ...saved, ...inTimetable, [TIMETABLE]: { selectedUnits: old }, 'kreditozrouti:schedule-slots': { slots, activeSlotId: null } })
	await page.goto('/courses')
	await expect(page.getByRole('main').getByText('4SA220').first()).toBeVisible()
	await expect(page.getByRole('main').getByText('4IT115').first()).toBeVisible()
	await expect(page.getByRole('region', { name: 'Uložené rozvrhy' })).toContainText('Hlavní')
	await expect(page.getByRole('alert')).toHaveCount(0)
	expect(codesOf(await storedTimetable(page))).toEqual(['4IT115', '4SA220'])
})

test('one damaged class does not take the others with it, and nothing is thrown away', async ({ page, remember, baseURL }) => {
	const saved = await savedTimetable(PLANS.informatics, CLASSES, baseURL)
	saved[TIMETABLE].selectedUnits[1] = { courseId: 'nothing', slotId: null }
	await remember({ ...saved, ...inTimetable })
	await page.goto('/courses')
	await expect(notice(page, 'Část uloženého rozvrhu nejde přečíst')).toBeVisible()
	await expect(page.getByRole('main').getByText('4SA220').first()).toBeVisible()
	expect(JSON.parse(await stored(page, `${TIMETABLE}:broken`)).selectedUnits).toHaveLength(2)
})

test('a text that is no timetable at all is kept aside', async ({ page, remember, baseURL }) => {
	await remember({ ...(await savedTimetable(PLANS.informatics, [], baseURL)), ...inTimetable, [TIMETABLE]: '{"selectedUnits":[{"cour' })
	await page.goto('/courses')
	await expect(notice(page, 'Část uloženého rozvrhu nejde přečíst')).toBeVisible()
	expect(await stored(page, `${TIMETABLE}:broken`)).toBe('{"selectedUnits":[{"cour')
})

test('a browser that is full says so and offers a link, which holds the timetable', async ({ page, remember, baseURL, anotherVisitor }) => {
	await remember({ ...(await savedTimetable(PLANS.informatics, CLASSES, baseURL)), ...inTimetable })
	await page.goto('/courses')
	await expect(page.getByRole('main').getByText('4SA220').first()).toBeVisible()
	await page.evaluate(() => {
		Storage.prototype.setItem = () => {
			throw new DOMException('full', 'QuotaExceededError')
		}
	})
	await page.getByRole('button', { name: 'Odebrat z rozvrhu' }).first().click()
	await expect(notice(page, 'Rozvrh se nepodařilo uložit do prohlížeče')).toBeVisible()

	const created = page.waitForResponse(response => response.url().endsWith('/api/share') && response.request().method() === 'POST')
	await page
		.getByRole('alert')
		.filter({ hasText: 'Rozvrh se nepodařilo uložit' })
		.getByRole('button', { name: /[Ss]dílet/ })
		.click()
	const { id } = await (await created).json()
	const friend = await anotherVisitor()
	await friend.goto(`/s/${id}`)
	await expect(friend.getByRole('main')).toContainText('1 předmět')
})

test('two open tabs show one timetable', async ({ page, context, remember, baseURL }) => {
	await remember({ ...(await savedTimetable(PLANS.informatics, CLASSES, baseURL)), ...inTimetable })
	await page.goto('/courses')
	const other = await context.newPage()
	await other.goto('/courses')
	await expect(other.getByRole('main').getByText('4SA220').first()).toBeVisible()

	await other.getByRole('button', { name: 'Odebrat z rozvrhu' }).first().click()
	const [left] = await storedTimetable(other)
	await expect(notice(page, 'Načetli jsme změny z jiné karty')).toBeVisible()
	const gone = left.courseIdent === '4SA220' ? '4IT115' : '4SA220'
	await expect(page.getByRole('main').getByText(gone)).toHaveCount(0)
	await expect(page.getByRole('main').getByText(left.courseIdent).first()).toBeVisible()
})

test('a course marked as completed stays so and leaves the study plan alone', async ({ page, remember, baseURL }) => {
	await remember(await savedTimetable(PLANS.informatics, [], baseURL))
	await page.goto('/courses')
	const before = JSON.parse(await stored(page, 'kreditozrouti:wizard'))
	await page
		.getByRole('button', { name: /^Předmět 4SA220:/ })
		.first()
		.click()
	await page.getByRole('button', { name: 'Označit jako dokončené' }).click()
	await expect.poll(async () => JSON.parse(await stored(page, 'kreditozrouti:wizard')).completedCourseIdents).toEqual(['4SA220'])
	await page.reload()
	await expect(page.getByRole('heading', { level: 1, name: 'Plánovač rozvrhu' })).toBeAttached()
	const after = JSON.parse(await stored(page, 'kreditozrouti:wizard'))
	expect(after.selectedStudyPlans).toEqual(before.selectedStudyPlans)
	expect(after).toMatchObject({ facultyId: before.facultyId, year: before.year, completed: true, completedCourseIdents: ['4SA220'] })
})
