import { addButtons, courseButton, expect, openCourse, PHONE, removeButtons, storedTimetable, test } from './support.mjs'

test.describe('an exchange student who speaks no Czech', () => {
	test.use({ ...PHONE, locale: 'en-GB' })

	test('finds a course taught in English', async ({ page }) => {
		await page.goto('/')
		await page.getByRole('dialog').getByRole('button', { name: 'Rozumím' }).tap()
		await page.getByRole('button', { name: 'English' }).tap()
		await expect(page.locator('html')).toHaveAttribute('lang', 'en')
		await page.getByRole('button', { name: /^OZS / }).tap()
		await page.getByRole('button', { name: /^2026 / }).tap()
		await page.getByRole('button', { name: /Z-EXC/ }).tap()
		await page
			.getByRole('button', { name: /^Continue/ })
			.last()
			.tap()
		await page.getByRole('button', { name: /^Skip/ }).last().tap()
		await expect(page).toHaveURL(/\/courses$/)

		await expect(courseButton(page, '1BP426')).toBeVisible()
		await openCourse(page, '1BP426')
		await addButtons(page).first().tap()
		await expect(removeButtons(page)).toHaveCount(1)
		expect((await storedTimetable(page)).map(unit => unit.courseIdent)).toContain('1BP426')
	})
})
