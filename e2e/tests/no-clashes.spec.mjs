import { addButtons, clashesOf, courseButton, expect, PHONE, PLANS, removeButtons, savedTimetable, storedTimetable, test } from './support.mjs'

const WEEK = [
	['4EK112', 'monday 16:15'],
	['4EK112', 'monday 18:00'],
	['4EK213', 'tuesday 14:30'],
	['4IT218', 'friday 09:15'],
	['4IZ232', 'friday 14:30'],
	['4IZ232', 'friday 16:15']
]

test.describe('one more elective', () => {
	test.use({ ...PHONE })

	test('offered without a clash fits the week in full', async ({ page, remember, baseURL }) => {
		await remember(await savedTimetable(PLANS.informatics, WEEK, baseURL))
		await page.goto('/courses')
		await expect(courseButton(page, '4SA220')).toBeVisible()

		await page.getByRole('button', { name: /^Filtry/ }).tap()
		const filters = page.getByRole('dialog')
		await filters.getByRole('button', { name: 'Bez kolizí' }).tap()
		const answered = page.waitForResponse(response => (response.request().postDataJSON()?.categories ?? []).includes('elective'))
		await filters.getByRole('checkbox', { name: /^Volitelné předměty/ }).check()
		const { data } = await (await answered).json()
		await page.keyboard.press('Escape')
		await expect(filters).toBeHidden()

		// A course that needs more than one kind of class, none of which is in the timetable yet.
		const taken = new Set(WEEK.map(([ident]) => ident))
		const kindsOf = course => new Set(course.units.flatMap(unit => unit.slots.map(slot => slot.type))).size
		const course = data.find(found => !taken.has(found.ident) && kindsOf(found) > 1)
		await courseButton(page, course.ident).tap()
		await expect(courseButton(page, course.ident)).toHaveAttribute('aria-expanded', 'true')
		// The switch is there only when some of the classes clash.
		const hideClashing = page.getByRole('main').getByRole('checkbox', { name: 'Skrýt kolize' })
		for (let kind = 0; kind < kindsOf(course); kind++) {
			if (await hideClashing.isVisible()) await hideClashing.check()
			await addButtons(page).first().tap()
			await expect(removeButtons(page)).toHaveCount(kind + 1)
		}

		const units = await storedTimetable(page)
		expect(units.map(unit => unit.courseIdent)).toContain(course.ident)
		expect(clashesOf(units)).toEqual([])
	})
})
