import { expect, expectAccessible, PHONE, test } from './support.mjs'

const FEEDBACK = 'kreditozrouti:feedback'
const RETURNING = { [FEEDBACK]: { submitted: false, dismissedAt: null, visitDays: ['2026-12-01', '2026-12-02'] } }

const cardOf = page => page.getByRole('dialog', { name: 'Líbí se ti Kreditožrouti?' })
const liked = page => cardOf(page).getByRole('button', { name: 'Aplikace se mi líbí', exact: true })
const answer = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), FEEDBACK)

/** Waits, in the time of the page, until the question comes by itself. */
async function openCard(page, remember) {
	await remember(RETURNING)
	await page.goto('/docs/cs/faq')
	await expect(page.locator('h1').first()).toBeVisible()
	await page.clock.runFor(95_000)
	await expect(cardOf(page)).toBeVisible()
}

test('the question about the app is announced, and every step of the scale has a name', async ({ page, remember }) => {
	await openCard(page, remember)
	await page.clock.runFor(100)
	await expect(page.locator('[aria-live]').filter({ hasText: 'Hodnocení najdeš na konci stránky' })).toHaveCount(1)
	await expect(liked(page)).toHaveCSS('cursor', 'pointer')
	await liked(page).click()
	const scale = cardOf(page).getByRole('group', { name: /Jak se ti s aplikací pracuje/ })
	await expect(scale.getByRole('radio')).toHaveCount(5)
	for (const name of ['Hrozně', 'Špatně', 'Ujde to', 'Dobře', 'Skvěle']) {
		await expect(scale.getByRole('radio', { name })).toHaveCount(1)
		await expect(scale.getByText(name)).toHaveCSS('cursor', 'pointer')
	}
	await expectAccessible(page)
})

test('only the chosen step stands out, by mouse and by keyboard, and it is what gets sent', async ({ page, remember }) => {
	await openCard(page, remember)
	await page.evaluate(() => {
		window.sent = []
		window.umami = { track: (event, data) => window.sent.push([event, data]) }
	})
	await liked(page).click()
	const weight = name =>
		cardOf(page)
			.getByText(name)
			.evaluate(label => getComputedStyle(label).fontWeight)
	await cardOf(page).getByText('Dobře').click()
	await expect(cardOf(page).getByRole('radio', { name: 'Dobře' })).toBeChecked()
	expect(await Promise.all(['Hrozně', 'Špatně', 'Ujde to', 'Dobře', 'Skvěle'].map(weight))).toEqual(['400', '400', '400', '600', '400'])
	// Safari does not focus what the mouse chose.
	await cardOf(page).getByRole('radio', { name: 'Dobře' }).focus()
	await page.keyboard.press('ArrowRight')
	await expect(cardOf(page).getByRole('radio', { name: 'Skvěle' })).toBeChecked()
	await cardOf(page).getByRole('button', { name: 'Odeslat zpětnou vazbu' }).click()
	await expect(cardOf(page)).toHaveCount(0)
	expect(await page.evaluate(() => window.sent.filter(([event]) => event === 'feedback'))).toEqual([['feedback', { thumbs: 'up', rating: 5 }]])
	expect((await answer(page)).submitted).toBe(true)
})

test('Escape closes the question without sending anything, and the keyboard goes on in the page', async ({ page, remember }) => {
	await openCard(page, remember)
	await page.evaluate(() => {
		window.sent = []
		window.umami = { track: event => window.sent.push(event) }
	})
	await liked(page).click()
	await cardOf(page).getByText('Dobře').click()
	await cardOf(page).getByRole('button', { name: 'Zavřít' }).focus()
	await page.keyboard.press('Escape')
	await expect(cardOf(page)).toHaveCount(0)
	await expect(page.locator('#main-content')).toBeFocused()
	expect(await page.evaluate(() => window.sent.filter(event => event === 'feedback'))).toEqual([])
	const { submitted, dismissedAt } = await answer(page)
	expect(submitted).toBe(false)
	expect(dismissedAt).not.toBeNull()
})

test.describe('on a phone', () => {
	test.use(PHONE)

	test('the scale fits the screen', async ({ page, remember }) => {
		await openCard(page, remember)
		await liked(page).tap()
		const right = await cardOf(page)
			.getByText('Skvěle')
			.evaluate(label => label.getBoundingClientRect().right)
		expect(right).toBeLessThanOrEqual(PHONE.viewport.width)
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.viewport.width)
	})
})
