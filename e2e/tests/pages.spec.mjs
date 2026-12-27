import { expect, PLANS, savedTimetable, test } from './support.mjs'

const PAGES = [
	'getting-started',
	'faq',
	'features/filters',
	'features/timetable',
	'features/optimizer',
	'features/tips-and-tricks',
	'mcp',
	'legal/privacy',
	'legal/terms'
]

for (const lang of ['cs', 'en']) {
	test(`the guide opens in ${lang}`, async ({ page }) => {
		for (const name of PAGES) {
			await page.goto(`/docs/${lang}/${name}`)
			await expect(page.locator('h1').first()).toBeVisible()
		}
	})
}

test('the terms name the registration in both languages', async ({ page }) => {
	await page.goto('/docs/en/legal/terms')
	await expect(page.locator('main')).toContainText('through the official InSIS enrollment system during registration')
	await page.goto('/docs/cs/legal/terms')
	await expect(page.locator('main')).toContainText('v období registrací')
})

test('the pages of the suite come with the content policy of the site', async ({ page }) => {
	const response = await page.goto('/')
	expect(response.headers()['content-security-policy-report-only']).toContain("script-src 'self' 'sha256-")
})

test('the theme and the language are kept', async ({ page, remember, baseURL }) => {
	await remember({ ...(await savedTimetable(PLANS.informatics, [], baseURL)), 'kreditozrouti:ui': { viewMode: 'list', colorScheme: 'dark' }, locale: 'en' })
	await page.goto('/courses')
	await expect(page.locator('html')).toHaveAttribute('lang', 'en')
	await expect(page.locator('html')).toHaveClass(/dark/)
	await page.reload()
	await expect(page.locator('html')).toHaveAttribute('lang', 'en')
	await expect(page.locator('html')).toHaveClass(/dark/)
})
