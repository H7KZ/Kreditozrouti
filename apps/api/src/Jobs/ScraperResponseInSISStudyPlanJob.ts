import type { ScraperInSISStudyPlan, ScraperInSISStudyPlanResponseJob } from '@kreditozrouti/types'
import type { Transaction } from 'kysely'
import { priorityOf } from '@kreditozrouti/core/domain'
import { sql } from 'kysely'
import { mysql } from '@api/clients'
import LoggerJobContext from '@api/Context/LoggerJobContext'
import { CourseTable, Database, NewStudyPlanCourseIdent, StudyPlanCourseIdentTable, StudyPlanCourseTable, StudyPlanTable } from '@api/Database/types'
import { insertFacultiesBatch } from '@api/Jobs/helpers'
import { periodScore } from '@api/Jobs/ScraperResponseInSISCourseJob'
import { flushResponseCachesInBackground } from '@api/Services/ResponseCacheService'

export default async function ScraperResponseInSISStudyPlanJob(data: ScraperInSISStudyPlanResponseJob): Promise<void> {
	const { plan } = data

	if (!plan) return

	const facultyId = plan.faculty?.ident ?? null

	if (!plan.ident || !facultyId || !plan.semester || !plan.year || !plan.mode_of_study) {
		LoggerJobContext.add({
			error: 'Missing required metadata (ident, faculty, semester, year, or mode of study) for study plan resolution',
			plan_ident: plan.ident
		})
		return
	}

	await insertFacultiesBatch(mysql, [facultyId])

	// All or nothing: the codes of a plan and its links to courses are two tables, and a course that InSIS dropped must not
	// stay in one of them. A deadlock repeats the whole job, see ScraperResponseHandler.
	const outcome = await mysql.transaction().execute(trx => savePlan(trx, plan, facultyId))
	LoggerJobContext.add(outcome)

	// A course saved during the transaction is not visible in it, and the job of that course did not see the new codes yet.
	LoggerJobContext.add({ linked_after_commit: await linkMissingCourses(outcome.study_plan_id) })

	flushResponseCachesInBackground()
}

async function savePlan(
	trx: Transaction<Database>,
	plan: ScraperInSISStudyPlan,
	facultyId: string
): Promise<{ study_plan_id: number; [key: string]: unknown }> {
	const key = { ident: plan.ident, faculty_id: facultyId, semester: plan.semester, year: plan.year, mode_of_study: plan.mode_of_study }
	const metadata = { url: plan.url, title: plan.title, level: plan.level, study_length: plan.study_length }

	await trx
		.insertInto(StudyPlanTable._table)
		.values({ ...key, ...metadata })
		.onDuplicateKeyUpdate(metadata)
		.execute()

	const { id: studyPlanId } = await trx
		.selectFrom(StudyPlanTable._table)
		.select('id')
		.where(eb => eb.and(key))
		.executeTakeFirstOrThrow()

	const context = { study_plan_id: studyPlanId, study_plan_ident: plan.ident }

	// No real plan is empty. Deleting here would empty the plan for every student after one misread page.
	if (!plan.courses || plan.courses.length === 0) return { ...context, warning: 'Study plan without courses, stored links kept' }

	const bestByCourseIdent = new Map<string, NewStudyPlanCourseIdent>()
	for (const item of plan.courses) {
		const candidate: NewStudyPlanCourseIdent = {
			study_plan_id: studyPlanId,
			course_ident: item.ident,
			group: item.group,
			category: item.category
		}
		const existing = bestByCourseIdent.get(item.ident)
		if (!existing || priorityOf(item.group, item.category) < priorityOf(existing.group, existing.category)) {
			bestByCourseIdent.set(item.ident, candidate)
		}
	}
	const rowsToInsert = [...bestByCourseIdent.values()]

	await trx
		.insertInto(StudyPlanCourseIdentTable._table)
		.values(rowsToInsert)
		.onDuplicateKeyUpdate({
			group: sql`VALUES(\`group\`)`, // group is a MySQL reserved word - must be escaped in VALUES()
			category: sql`VALUES(category)`
		})
		.execute()

	const deletedCodes = await deleteUnlisted(trx, StudyPlanCourseIdentTable._table, studyPlanId, bestByCourseIdent)
	const deletedLinks = await deleteUnlisted(trx, StudyPlanCourseTable._table, studyPlanId, bestByCourseIdent)
	const linkedCount = await linkPlanToCourses(trx, rowsToInsert)

	return {
		...context,
		linked_course_count: linkedCount,
		incoming_course_count: rowsToInsert.length,
		deleted_course_count: Math.max(deletedCodes, deletedLinks)
	}
}

/** Each table is compared with the page on its own, so rows that an earlier interrupted write left in only one of them go too. */
async function deleteUnlisted(
	trx: Transaction<Database>,
	table: typeof StudyPlanCourseIdentTable._table | typeof StudyPlanCourseTable._table,
	studyPlanId: number,
	listed: ReadonlyMap<string, unknown>
): Promise<number> {
	const stored = await trx.selectFrom(table).select(['id', 'course_ident']).where('study_plan_id', '=', studyPlanId).execute()
	const unlisted = stored.filter(row => !listed.has(row.course_ident)).map(row => row.id)

	// By id: point locks, not a range lock.
	if (unlisted.length > 0) await trx.deleteFrom(table).where('id', 'in', unlisted).execute()
	return unlisted.length
}

/** The newest row of every course code; a plan lists codes, and a code has one row per semester it was taught in. */
export function newestCourseIds(courses: { id: number; ident: string; year: number | null; semester: string | null }[]): Map<string, number> {
	const newest = new Map<string, { id: number; score: number }>()
	for (const { id, ident, year, semester } of courses) {
		const score = periodScore(year, semester)
		const best = newest.get(ident)
		if (!best || score > best.score) newest.set(ident, { id, score })
	}
	return new Map([...newest].map(([ident, { id }]) => [ident, id]))
}

/**
 * Links plans to the stored courses they list but are not linked to.
 *
 * @param studyPlanId Only this plan; every plan when left out.
 * @returns The number of links that were missing.
 */
export async function linkMissingCourses(studyPlanId?: number): Promise<number> {
	const rows = await mysql
		.selectFrom(`${StudyPlanCourseIdentTable._table} as listed`)
		.innerJoin(`${CourseTable._table} as c`, 'c.ident', 'listed.course_ident')
		.leftJoin(`${StudyPlanCourseTable._table} as link`, join =>
			join.onRef('link.study_plan_id', '=', 'listed.study_plan_id').onRef('link.course_ident', '=', 'listed.course_ident')
		)
		.select(['listed.study_plan_id', 'listed.course_ident', 'listed.group', 'listed.category', 'c.id', 'c.ident', 'c.year', 'c.semester'])
		.where('link.id', 'is', null)
		.$if(studyPlanId !== undefined, query => query.where('listed.study_plan_id', '=', studyPlanId!))
		.execute()

	const newest = newestCourseIds(rows)
	const links = rows
		.filter(row => newest.get(row.ident) === row.id)
		.map(({ study_plan_id, course_ident, group, category, id }) => ({ study_plan_id, course_ident, group, category, course_id: id }))
	// A course job may add the same link meanwhile.
	if (links.length > 0) await mysql.insertInto(StudyPlanCourseTable._table).ignore().values(links).execute()
	return links.length
}

/**
 * Links the plan to courses that are already stored and refreshes the group and category of its links. Course scrapes
 * link too, but only the codes they visit, so a new plan would otherwise stay empty until every course is read again.
 */
async function linkPlanToCourses(trx: Transaction<Database>, entries: NewStudyPlanCourseIdent[]): Promise<number> {
	const courses = await trx
		.selectFrom(CourseTable._table)
		.select(['id', 'ident', 'year', 'semester'])
		.where(
			'ident',
			'in',
			entries.map(entry => entry.course_ident)
		)
		.execute()
	const courseIds = newestCourseIds(courses)

	const links = entries.flatMap(entry => {
		const courseId = courseIds.get(entry.course_ident)
		return courseId === undefined ? [] : [{ ...entry, course_id: courseId }]
	})
	if (links.length === 0) return 0

	await trx
		.insertInto(StudyPlanCourseTable._table)
		.values(links)
		// An existing link keeps its course: the course job moves it when a newer semester appears.
		.onDuplicateKeyUpdate({ group: sql`VALUES(\`group\`)`, category: sql`VALUES(category)` })
		.execute()

	return links.length
}
