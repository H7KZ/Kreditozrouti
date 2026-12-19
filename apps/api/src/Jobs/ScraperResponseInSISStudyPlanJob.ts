import type { ScraperInSISStudyPlanResponseJob } from '@kreditozrouti/types'
import { priorityOf } from '@kreditozrouti/core/domain'
import { sql } from 'kysely'
import { mysql } from '@api/clients'
import LoggerJobContext from '@api/Context/LoggerJobContext'
import { CourseTable, NewStudyPlanCourseIdent, StudyPlanCourseIdentTable, StudyPlanCourseTable, StudyPlanTable } from '@api/Database/types'
import { insertFacultiesBatch } from '@api/Jobs/helpers'
import { periodScore } from '@api/Jobs/ScraperResponseInSISCourseJob'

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

	const planMetadata = {
		url: plan.url,
		title: plan.title,
		level: plan.level,
		study_length: plan.study_length
	}

	await mysql
		.insertInto(StudyPlanTable._table)
		.values({
			ident: plan.ident,
			faculty_id: facultyId,
			semester: plan.semester,
			year: plan.year,
			mode_of_study: plan.mode_of_study,
			...planMetadata
		})
		.onDuplicateKeyUpdate(planMetadata)
		.execute()

	const planRow = await mysql
		.selectFrom(StudyPlanTable._table)
		.select('id')
		.where('ident', '=', plan.ident)
		.where('faculty_id', '=', facultyId)
		.where('semester', '=', plan.semester)
		.where('year', '=', plan.year)
		.where('mode_of_study', '=', plan.mode_of_study)
		.executeTakeFirstOrThrow()

	const studyPlanId = planRow.id

	LoggerJobContext.add({
		study_plan_id: studyPlanId,
		study_plan_ident: plan.ident
	})

	// No real plan is empty. Deleting here would empty the plan for every student after one misread page.
	if (!plan.courses || plan.courses.length === 0) {
		LoggerJobContext.add({ warning: 'Study plan without courses, stored links kept' })
		return
	}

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

	// Fetch existing rows for this plan
	const existingRows = await mysql
		.selectFrom(StudyPlanCourseIdentTable._table)
		.select(['id', 'course_ident', 'group', 'category'])
		.where('study_plan_id', '=', studyPlanId)
		.execute()

	if (rowsToInsert.length > 0) {
		await mysql
			.insertInto(StudyPlanCourseIdentTable._table)
			.values(rowsToInsert)
			.onDuplicateKeyUpdate({
				group: sql`VALUES(\`group\`)`, // group is a MySQL reserved word - must be escaped in VALUES()
				category: sql`VALUES(category)`
			})
			.execute()
	}

	// DELETE only the specific IDs no longer in the plan - point locks, not a range lock
	const newIdents = new Set(rowsToInsert.map(r => r.course_ident))
	const staleIdents = existingRows.filter(e => !newIdents.has(e.course_ident))
	const toDeleteIds = staleIdents.map(e => e.id)
	const toDeleteIdents = staleIdents.map(e => e.course_ident)

	if (toDeleteIds.length > 0) {
		await mysql.deleteFrom(StudyPlanCourseIdentTable._table).where('id', 'in', toDeleteIds).execute()
		await mysql.deleteFrom(StudyPlanCourseTable._table).where('study_plan_id', '=', studyPlanId).where('course_ident', 'in', toDeleteIdents).execute()
	}

	const linkedCount = await linkPlanToCourses(rowsToInsert)

	LoggerJobContext.add({
		linked_course_count: linkedCount,
		incoming_course_count: rowsToInsert.length,
		deleted_course_count: toDeleteIds.length
	})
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
 * Links the plan to courses that are already stored and refreshes the group and category of its links. Course scrapes
 * link too, but only the codes they visit, so a new plan would otherwise stay empty until every course is read again.
 */
async function linkPlanToCourses(entries: NewStudyPlanCourseIdent[]): Promise<number> {
	const courses = await mysql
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

	await mysql
		.insertInto(StudyPlanCourseTable._table)
		.values(links)
		// An existing link keeps its course: the course job moves it when a newer semester appears.
		.onDuplicateKeyUpdate({ group: sql`VALUES(\`group\`)`, category: sql`VALUES(category)` })
		.execute()

	return links.length
}
