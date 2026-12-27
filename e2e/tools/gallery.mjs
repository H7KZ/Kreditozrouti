/**
 * Takes a picture of every screen at the given widths, themes and languages, and lists accessibility errors and small
 * touch targets next to them.
 *
 *   SHOTS_DIR=out BASE_URL=http://localhost:47173 node e2e/tools/gallery.mjs [--widths 375,1280] [--themes light,dark] [--langs cs,en] [--only courses] [--no-axe]
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { open, SHOTS } from './lib.mjs'

const { values } = parseArgs({
	options: {
		widths: { type: 'string', default: '375,1280' },
		themes: { type: 'string', default: 'light,dark' },
		langs: { type: 'string', default: 'cs' },
		only: { type: 'string', default: '' },
		'no-axe': { type: 'boolean', default: false }
	}
})

const firstRow = page => page.locator('main [aria-expanded="false"]').filter({ visible: true }).first()
const settled = async page => {
	await page.waitForLoadState('networkidle')
	await page.waitForTimeout(250)
}

/** name, prepared state, view, path, and what to do before the picture */
const SCREENS = [
	['home', 'seen', undefined, '/'],
	['onboarding', 'new', undefined, '/', null, { browserLang: 'en-GB' }],
	['wizard-year', 'seen', undefined, '/', page => page.getByText('FIS', { exact: true }).first().click()],
	['courses', 'planned', 'list', '/courses'],
	['course-open', 'planned', 'list', '/courses', page => firstRow(page).click()],
	['timetable', 'timetable', 'timetable', '/courses'],
	['timetable-empty', 'planned', 'timetable', '/courses'],
	['timetable-clashing', 'clashing', 'timetable', '/courses'],
	['timetable-full-slots', 'full-slots', 'timetable', '/courses'],
	['timetable-last-semester', 'last-semester', 'timetable', '/courses'],
	['optimizer', 'planned', 'optimizer', '/courses'],
	['share-missing', 'seen', undefined, '/s/abcdefgh'],
	['about', 'seen', undefined, '/about'],
	['not-found', 'seen', undefined, '/nope'],
	['docs-start', 'seen', undefined, '/docs/cs/getting-started'],
	['docs-faq', 'seen', undefined, '/docs/cs/faq'],
	['docs-privacy', 'seen', undefined, '/docs/cs/legal/privacy']
].filter(([name]) => !values.only || values.only.split(',').includes(name))

const jobs = []
for (const width of values.widths.split(',').map(Number))
	for (const theme of values.themes.split(','))
		for (const lang of values.langs.split(',')) for (const screen of SCREENS) jobs.push({ width, theme, lang, screen })

const report = []

async function run({ width, theme, lang, screen: [name, state, view, path, act, options] }) {
	const session = await open({ state, view, width, theme, lang, ...options })
	try {
		await session.page.goto(session.base + path.replace('/docs/cs/', `/docs/${lang}/`))
		await settled(session.page)
		if (act) {
			await act(session.page)
			await settled(session.page)
		}
		await session.shot(name)
		const entry = { name, width, theme, lang, problems: session.problems, blocked: session.blocked }
		entry.overflow = await session.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
		if (!values['no-axe']) entry.axe = await session.axe()
		if (width < 700) entry.small = await session.smallTargets()
		report.push(entry)
	} catch (error) {
		report.push({ name, width, theme, lang, failed: String(error).split('\n')[0] })
	} finally {
		await session.close()
	}
}

await Promise.all(
	Array.from({ length: 4 }, async () => {
		for (let job = jobs.shift(); job; job = jobs.shift()) await run(job)
	})
)

writeFileSync(join(SHOTS, 'report.json'), JSON.stringify(report, null, '\t'))
for (const { name, width, theme, lang, failed, axe = [], small = [], overflow, problems = [] } of report) {
	console.log(`${name} ${width} ${theme} ${lang}: ${failed ?? `axe ${axe.length}, small ${small.length}, overflow ${overflow}, console ${problems.length}`}`)
	for (const line of axe) console.log(`   ${line}`)
}
