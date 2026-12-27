/**
 * Writes the course data of the browser suite from a filled local database: a few study plans and about a hundred of
 * their courses. Names of people are replaced by invented ones and long texts are cut, so nothing here says anything
 * about a real person. Run it again only when the tests need other courses, and read the diff.
 *
 *   node e2e/seed/export.mjs            # writes e2e/seed/courses.json
 */
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const mysql = createRequire(resolve('apps/api/package.json'))('mysql2/promise')

const PLANS = { thirdYear: 554, firstYear: 467, exchange: 862 }

/** Plans that only have to stand in the list of the wizard. */
const LISTED_PLANS = `faculty_id = 'FIS' AND year = 2026 AND semester = 'ZS' AND (level LIKE 'bakal%' OR ident LIKE 'N-%')`

/** Courses the tests name: weekly, on dates, on a weekend, without a time, with conditions, in English. */
const NAMED = [
	...['4IT101', '4IT107', '4IT108', '4IT115', '4IT216', '4IT218', '4IZ210', '4IZ232', '4IZ268', '4MM107', '4DM201', '4DM205', '4DM223', '4DM414'],
	...['4EK112', '4EK201', '4EK212', '4EK213', '4EK317', '4EK421', '4SA111', '4SA220', '4ST201', '4ST204', '4ST660', '44F102', '2IB356', '2RO212'],
	...['55F100', '2SE202', '1FU397', '3PS435', '2AJ211', '1FU496', '2PR102']
]

const db = await mysql.createConnection({
	host: '127.0.0.1',
	port: Number(process.env.ISOLATED_MYSQL_PORT ?? 47306),
	user: 'root',
	password: 'root',
	database: 'kreditozrouti',
	dateStrings: true
})
const rows = async (sql, params = []) => (await db.query(sql, params))[0]

const plans = await rows(`SELECT * FROM insis_study_plans WHERE id IN (?) OR (${LISTED_PLANS}) ORDER BY id`, [Object.values(PLANS)])

/** The first `count` courses of a plan by code, so that lists have more than one page. */
const ofPlan = (plan, count) =>
	rows(
		`SELECT DISTINCT c.ident FROM insis_study_plans_courses pc JOIN insis_courses c ON c.ident = pc.course_ident
		 WHERE pc.study_plan_id = ? AND c.semester = 'LS' AND c.year = 2026 ORDER BY c.ident LIMIT ?`,
		[plan, count]
	)
const idents = [
	...new Set(
		[...NAMED, ...(await ofPlan(PLANS.thirdYear, 40)), ...(await ofPlan(PLANS.firstYear, 40)), ...(await ofPlan(PLANS.exchange, 30))].map(c => c.ident ?? c)
	)
].sort()

const courses = await rows(`SELECT * FROM insis_courses WHERE ident IN (?) AND year = 2026 AND semester = 'LS' ORDER BY ident`, [idents])
const courseIds = courses.map(course => course.id)
const units = await rows('SELECT * FROM insis_courses_units WHERE course_id IN (?) ORDER BY id', [courseIds])
const slots = await rows('SELECT * FROM insis_courses_units_slots WHERE unit_id IN (?) ORDER BY id', [units.map(unit => unit.id)])
const assessments = await rows('SELECT * FROM insis_courses_assessments WHERE course_id IN (?) ORDER BY id', [courseIds])
const planIds = plans.map(plan => plan.id)
const planCourses = await rows('SELECT * FROM insis_study_plans_courses WHERE study_plan_id IN (?) AND course_ident IN (?) ORDER BY id', [planIds, idents])
const planIdents = await rows('SELECT * FROM insis_study_plans_course_idents WHERE study_plan_id IN (?) AND course_ident IN (?) ORDER BY id', [planIds, idents])
const faculties = await rows('SELECT * FROM insis_faculties ORDER BY id')
await db.end()

const FIRST = ['Jana', 'Petr', 'Eva', 'Tomáš', 'Lucie', 'Martin', 'Hana', 'Pavel', 'Šárka', 'Jiří', 'Alena', 'Ondřej']
const LAST = ['Dubová', 'Javor', 'Lípová', 'Buk', 'Olšová', 'Smrk', 'Jedličková', 'Topol', 'Vrbinová', 'Modřín', 'Habrová', 'Jasan', 'Břízová', 'Klen']
const invented = new Map()
/** The same person keeps one invented name; the titles stay, because sorting and long names depend on them. */
function person(name) {
	if (!name || name.trim() === '-') return name
	if (!invented.has(name)) {
		const i = invented.size
		const [before = '', after = ''] = [/^((?:\S+\.\s+(?:et\s+)?)*)/.exec(name)?.[1] ?? '', /(,.*)$/.exec(name)?.[1] ?? '']
		// Endings of one list match the endings of the other: a woman's name goes with a woman's surname.
		const last = LAST[(i * 5) % LAST.length]
		const women = last.endsWith('á')
		const first = FIRST.filter(n => /(a|e|ie)$/.test(n) === women)[i % 6]
		invented.set(name, `${before}${first} ${last}${i >= LAST.length ? ` ${'ABCDEFGHIJ'[Math.floor(i / LAST.length) % 10]}.` : ''}${after}`)
	}
	return invented.get(name)
}
const people = list => list && list.split('|').map(person).join('|')
/** Texts of courses name people too, always with a title. */
const withoutPeople = text => text?.replace(/(?:(?:prof|doc|Ing|Mgr|Bc|Dr|[JPR][A-Za-z]{1,2}Dr)\.\s+)+\p{Lu}[\p{L}-]+\s+\p{Lu}[\p{L}-]+/gu, 'Ing. Pavel Buk')
const cut = (text, length = 160) => (text && text.length > length ? `${text.slice(0, length).replace(/\s+\S*$/, '')}...` : text)

const STAMPS = ['created_at', 'updated_at', 'last_scraped_at']
const TEXTS = /^(aims|course_contents)/
const HIDDEN = /^(guarantors|last_modified|content_hash|learning|special|literature|study_load|required_work)/

/** Notes and literature name real people, so they are written here: one short, one long, one with a condition. */
const NOTES = [
	'Pro studenty 2. ročníku.',
	'Výuka probíhá v angličtině ve třech dnech od 9:00 do 16:00 s polední přestávkou. První den začíná úvodní přednáškou, poslední den končí testem. Účast je povinná ve všech třech dnech, materiály dostanou zapsaní studenti předem.',
	'Místnost se může změnit, sleduj InSIS.'
]

const clean = (row, table) => {
	const result = {}
	for (const [key, value] of Object.entries(row)) {
		if (value === null || STAMPS.includes(key) || HIDDEN.test(key)) continue
		if (table === 'courses' && TEXTS.test(key)) result[key] = cut(withoutPeople(value))
		else if (key === 'note') result[key] = NOTES[row.id % NOTES.length]
		else if (key === 'lecturers') result[key] = people(value)
		else if (key === 'lecturer') result[key] = person(value)
		else result[key] = value
	}
	return result
}

const data = {
	insis_faculties: faculties,
	insis_courses: courses,
	insis_courses_units: units,
	insis_courses_units_slots: slots,
	insis_courses_assessments: assessments,
	insis_study_plans: plans,
	insis_study_plans_courses: planCourses,
	insis_study_plans_course_idents: planIdents
}
const lines = Object.entries(data).map(
	([table, list]) =>
		`\t${JSON.stringify(table)}: [\n${list.map(row => `\t\t${JSON.stringify(clean(row, table === 'insis_courses' ? 'courses' : table))}`).join(',\n')}\n\t]`
)
writeFileSync('e2e/seed/courses.json', `{\n${lines.join(',\n')}\n}\n`)
console.log(
	Object.fromEntries(Object.entries(data).map(([table, list]) => [table, list.length])),
	'missing:',
	NAMED.filter(i => !courses.some(c => c.ident === i))
)
