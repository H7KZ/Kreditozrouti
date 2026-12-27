import { addButtons, choosePlan, creditsOf, expect, openCourse, PHONE, removeButtons, storedTimetable, test } from './support.mjs'

test.describe('a first-year student on a phone', () => {
	test.use({ ...PHONE })

	test('gets from the start page to three courses without a clash', async ({ page }) => {
		await page.goto('/')
		await expect(page.getByRole('heading', { level: 2, name: 'Vyber fakultu' })).toBeVisible()
		await choosePlan(page, /B-AIN(?!\d)/)

		for (const [index, ident] of ['4IT107', '4IT108', '4MM107'].entries()) {
			await openCourse(page, ident)
			await addButtons(page).first().tap()
			await expect(removeButtons(page)).toHaveCount(1)
			expect(creditsOf(await storedTimetable(page))).toBe([5, 14, 20][index])
			await openedAgain(page, ident)
		}

		await page.getByRole('button', { name: /^Můj rozvrh/ }).tap()
		await expect(page.getByRole('main')).toContainText('bez kolizí')
		await expect(page.getByRole('main')).toContainText('20 ECTS')
		const units = await storedTimetable(page)
		expect([...new Set(units.map(unit => unit.courseIdent))].sort()).toEqual(['4IT107', '4IT108', '4MM107'])
	})

	test('finds the choices again after a reload', async ({ page }) => {
		await page.goto('/')
		await page.getByRole('button', { name: /^FIS / }).tap()
		await page.getByRole('button', { name: /^2026 / }).tap()
		await expect(page.getByText('FIS → 2026/2027')).toBeVisible()
		await page.reload()
		await expect(page.getByText('FIS → 2026/2027')).toBeVisible()
	})
})

/** Closes the course again, so that the buttons on the page belong to the next one only. */
async function openedAgain(page, ident) {
	const button = page
		.getByRole('button', { name: new RegExp(`^Předmět ${ident}:`) })
		.filter({ visible: true })
		.first()
	await button.tap()
	await expect(button).toHaveAttribute('aria-expanded', 'false')
}
