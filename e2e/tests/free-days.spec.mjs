import { creditsOf, expect, PHONE, PLANS, savedTimetable, storedTimetable, test, weekdayOf } from './support.mjs'

const BLOCKED = ['wednesday', 'thursday']

test.describe('a student who works on Wednesdays and Thursdays', () => {
	test.use({ ...PHONE })

	test.beforeEach(async ({ page, remember, baseURL }) => {
		await remember(await savedTimetable(PLANS.informatics, [], baseURL))
		await page.goto('/courses')
		await page.getByRole('button', { name: /^Optimalizátor/ }).tap()
		await expect(page.getByRole('heading', { name: 'Předměty k rozplánování' })).toBeVisible()
	})

	async function ask(page, idents) {
		const search = page.getByPlaceholder('Hledat podle kódu nebo názvu…')
		for (const ident of idents) {
			await search.fill(ident)
			await page
				.getByRole('main')
				.getByRole('button', { name: new RegExp(ident) })
				.first()
				.tap()
		}
		const blocked = page.getByRole('group', { name: 'Zakázané časy' })
		for (const day of ['Středa', 'Čtvrtek']) await blocked.getByRole('button', { name: day }).tap()
		await blocked.getByLabel('Od').fill('00:00')
		await blocked.getByLabel('Do').fill('23:59')
		await blocked.getByRole('button', { name: 'Přidat' }).tap()
		await page.getByRole('button', { name: 'Vygenerovat rozvrhy' }).tap()
		await expect(page.getByText('Navrhované rozvrhy').filter({ visible: true })).toBeVisible()
	}

	test('gets 30 credits on the other days', async ({ page }) => {
		await ask(page, ['4IT115', '4IT216', '4IT218', '4EK212', '4IZ268'])
		await page.getByRole('button', { name: /^Varianta 1/ }).tap()
		await page.getByRole('dialog').getByRole('button', { name: 'Použít tento rozvrh' }).tap()
		await expect(page.getByRole('dialog')).toBeHidden()

		const units = await storedTimetable(page)
		expect(creditsOf(units)).toBe(30)
		expect(units.filter(unit => BLOCKED.includes(weekdayOf(unit)))).toEqual([])
	})

	test('is told when a course is taught on a blocked day, even once', async ({ page }) => {
		// Three whole days in March, the last of them a Wednesday.
		await ask(page, ['4IT115', '2IB356'])
		await expect(page.getByRole('button', { name: /^Varianta/ })).toHaveCount(0)
		await page.getByRole('button', { name: /^Vypouští/ }).tap()
		await page.getByRole('dialog').getByRole('button', { name: 'Použít tento rozvrh' }).tap()
		await expect(page.getByRole('dialog')).toBeHidden()
		expect([...new Set((await storedTimetable(page)).map(unit => unit.courseIdent))]).toEqual(['4IT115'])
	})
})
