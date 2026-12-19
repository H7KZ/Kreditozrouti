import type {
	InSISDay,
	ScraperInSISCourse,
	ScraperInSISCourseAssessmentMethod,
	ScraperInSISCourseLecturer,
	ScraperInSISCourseResponseJob,
	ScraperInSISCourseTimetableSlot,
	ScraperInSISCourseTimetableUnit
} from '@kreditozrouti/types'
import { timeToMinutes } from '@kreditozrouti/core/domain'
import { extractSemester, extractYear } from '@kreditozrouti/core/utils'
import { InSISDayValues } from '@kreditozrouti/types'
import { sql, Transaction } from 'kysely'
import { mysql, redis } from '@api/clients'
import LoggerJobContext from '@api/Context/LoggerJobContext'
import {
	CourseAssessmentTable,
	CourseLecturerTable,
	CourseTable,
	CourseUnitSlotTable,
	CourseUnitTable,
	Database,
	LecturerTable,
	NewCourse,
	NewCourseUnit,
	NewCourseUnitSlot,
	StudyPlanCourseIdentTable,
	StudyPlanCourseTable
} from '@api/Database/types'
import { insertFacultiesBatch } from '@api/Jobs/helpers'
import { parsePrerequisites } from '@api/Services/PrerequisiteParser'
import { flushResponseCaches } from '@api/Services/ResponseCacheService'

/** Order of the semesters inside one academic year: LS follows ZS. */
const SEMESTER_RANK: Partial<Record<string, number>> = { ZS: 0, LS: 1 }

/** A course InSIS reports as gone is deleted only when a second scrape, at least this long after the first, says so too. */
const NOT_FOUND_CONFIRM_MS = 20 * 60 * 60 * 1000
const NOT_FOUND_MEMORY_SECONDS = 30 * 24 * 60 * 60
const notFoundKey = (courseId: number): string => `scrape:not-found:${courseId}`

function parseDay(raw: string | null): InSISDay | null {
	if (!raw) return null
	return (InSISDayValues as readonly string[]).includes(raw) ? (raw as InSISDay) : null
}

function parseFrequency(raw: string | null): 'weekly' | 'single' | null {
	if (!raw) return null
	if (raw === 'single') return 'single'
	return 'weekly'
}

/** Orders course instances in time, so the newest one can win. */
export function periodScore(year: number | null, semester: string | null): number {
	return (year ?? -1) * 10 + (SEMESTER_RANK[semester ?? ''] ?? 0)
}

// Splits raw InSIS level strings like "magisterský navazující (druhý cyklus): 2"
// into { level: "magisterský navazující", year_of_study: 2 }
// Strips parenthetical qualifiers so values match LEVEL_NORM keys.
function parseLevelAndYear(raw: string | null): { level: string | null; year_of_study: number | null } {
	if (!raw) return { level: null, year_of_study: null }
	const m = /^(.*?):\s*(\d+)\s*$/.exec(raw)
	const levelText = (m ? m[1] : raw).replace(/\s*\([^)]+\)/g, '').trim()
	return { level: levelText || null, year_of_study: m ? parseInt(m[2], 10) : null }
}

export function buildCoursePayload(course: ScraperInSISCourse, facultyId: string | null): Omit<NewCourse, 'last_scraped_at'> {
	const { level, year_of_study } = parseLevelAndYear(course.level)
	const parsed = parsePrerequisites(course.prerequisites, course.recommended_programmes)
	return {
		id: course.id,
		url: course.url,
		ident: course.ident ?? '',
		// InSIS leaves the title in the language of instruction empty on some courses
		title: course.title ?? course.title_cs ?? course.title_en,
		title_cs: course.title_cs,
		title_en: course.title_en,
		ects: course.ects != null ? (v => (Number.isNaN(v) ? null : v))(parseFloat(course.ects)) : null,
		faculty_id: facultyId,
		mode_of_delivery: course.mode_of_delivery,
		mode_of_completion: course.mode_of_completion,
		languages:
			course.languages
				?.split(/[,;]\s*/)
				.filter(Boolean)
				.join('|') ?? null,
		level,
		year_of_study,
		semester: extractSemester(course.period),
		year: extractYear(course.period),
		lecturers: course.lecturers,
		prerequisites: course.prerequisites,
		recommended_programmes: course.recommended_programmes,
		required_work_experience: course.required_work_experience,
		aims_of_the_course: course.aims_of_the_course,
		learning_outcomes: course.learning_outcomes,
		course_contents: course.course_contents,
		special_requirements: course.special_requirements,
		guarantors: course.guarantors,
		last_modified_date: course.last_modified_date,
		last_modified_by: course.last_modified_by,
		study_load: course.study_load ? JSON.stringify(course.study_load) : null,
		literature_required: course.literature_required,
		literature_recommended: course.literature_recommended,
		aims_of_the_course_en: course.aims_of_the_course_en,
		learning_outcomes_en: course.learning_outcomes_en,
		course_contents_en: course.course_contents_en,
		special_requirements_en: course.special_requirements_en,
		literature_required_en: course.literature_required_en,
		literature_recommended_en: course.literature_recommended_en,
		prerequisites_en: course.prerequisites_en,
		recommended_programmes_en: course.recommended_programmes_en,
		required_work_experience_en: course.required_work_experience_en,
		blocked_by_course_idents: parsed.blocked_by_course_idents ? JSON.stringify(parsed.blocked_by_course_idents) : null,
		excluded_after_course_idents: parsed.excluded_after_course_idents ? JSON.stringify(parsed.excluded_after_course_idents) : null,
		concurrent_exclusion_idents: parsed.concurrent_exclusion_idents ? JSON.stringify(parsed.concurrent_exclusion_idents) : null,
		recommended_before_course_idents: parsed.recommended_before_course_idents ? JSON.stringify(parsed.recommended_before_course_idents) : null,
		content_hash_cs: course.content_hash_cs,
		content_hash_en: course.content_hash_en
	}
}

/** Columns filled from the English version of the page. */
const ENGLISH_PAGE_FIELDS: ReadonlySet<string> = new Set([
	'aims_of_the_course_en',
	'learning_outcomes_en',
	'course_contents_en',
	'special_requirements_en',
	'literature_required_en',
	'literature_recommended_en',
	'prerequisites_en',
	'recommended_programmes_en',
	'required_work_experience_en',
	'content_hash_en'
])

/**
 * @param storedEnglish English names by Czech name. Pass it when the English page could not be fetched: its hash stays
 * stored, so nothing would ever restore the names.
 */
export function buildAssessmentRows(
	methods: ScraperInSISCourseAssessmentMethod[],
	storedEnglish?: ReadonlyMap<string | null, string | null>
): { method: string | null; method_en: string | null; weight: number | null }[] {
	return [...new Map(methods.map(m => [m.method, m])).values()].map(m => ({
		method: m.method,
		method_en: m.method_en ?? storedEnglish?.get(m.method) ?? null,
		weight: m.weight != null ? parseFloat(m.weight) : null
	}))
}

export function buildSlotShape(slot: ScraperInSISCourseTimetableSlot): {
	type: string | null
	frequency: 'weekly' | 'single' | null
	date: string | null
	day: InSISDay | null
	time_from: number | null
	time_to: number | null
	location: string | null
} {
	return {
		type: slot.type,
		frequency: parseFrequency(slot.frequency),
		date: slot.date,
		day: parseDay(slot.day),
		time_from: timeToMinutes(slot.time_from),
		time_to: timeToMinutes(slot.time_to),
		location: slot.location
	}
}

/**
 * Syncs a scraped InSIS course into the database.
 */
export default async function ScraperResponseInSISCourseJob(data: ScraperInSISCourseResponseJob): Promise<void> {
	const { course } = data

	LoggerJobContext.add({
		course_id: course?.id,
		course_ident: course?.ident
	})

	if (course === null) {
		if (data.course_id) {
			await handleNotFound(data.course_id)
		} else {
			LoggerJobContext.add({ skipped_no_id: true })
		}
		return
	}

	if (!course.id) {
		LoggerJobContext.add({ skipped_no_id: true })
		return
	}

	await redis.del(notFoundKey(course.id))

	const facultyId = course.faculty?.ident ?? null

	await insertFacultiesBatch(mysql, [course.faculty?.ident, ...(course.study_plans?.map(p => p.facultyIdent) ?? [])])

	if (course.content_hash_cs) {
		const existing = await mysql
			.selectFrom(CourseTable._table)
			.select(['content_hash_cs', 'content_hash_en'])
			.where('id', '=', course.id)
			.executeTakeFirst()

		const csUnchanged = existing?.content_hash_cs === course.content_hash_cs
		const enUnchanged = !course.content_hash_en || existing?.content_hash_en === course.content_hash_en

		if (csUnchanged && enUnchanged) {
			LoggerJobContext.add({ skipped_unchanged: true })

			// Lecturer links are not part of the content hash, so they still need to be backfilled for unchanged courses.
			await syncLecturers(course.id, course.lecturer_refs)

			// Neither are the plan links: a plan scraped after this course may have started listing it.
			await syncStudyPlansFromCourse(course.id, course.ident ?? '', extractYear(course.period), extractSemester(course.period))

			await mysql
				.updateTable(CourseTable._table)
				.set({ last_scraped_at: new Date().toISOString().slice(0, 19).replace('T', ' ') })
				.where('id', '=', course.id)
				.execute()

			await redis.publish(`course:updated:${course.id}`, JSON.stringify({ status: 'done', courseId: course.id, updatedAt: new Date().toISOString() }))

			return
		}
	}

	await mysql.transaction().execute(async trx => {
		const coursePayload: NewCourse = {
			...buildCoursePayload(course, facultyId),
			last_scraped_at: new Date().toISOString().slice(0, 19).replace('T', ' ')
		}

		// eslint-disable-next-line @typescript-eslint/no-unused-vars
		const { id, ...fullUpdate } = coursePayload
		// No English hash means the English page could not be fetched, not that its texts are gone.
		const updatePayload = course.content_hash_en
			? fullUpdate
			: (Object.fromEntries(Object.entries(fullUpdate).filter(([key]) => !ENGLISH_PAGE_FIELDS.has(key))) as typeof fullUpdate)

		await trx.insertInto(CourseTable._table).values(coursePayload).onDuplicateKeyUpdate(updatePayload).execute()

		if (course.assessment_methods) await syncAssessmentMethods(trx, course.id, course.assessment_methods, Boolean(course.content_hash_en))
		if (course.timetable) await syncTimetable(trx, course.id, course.timetable)
	})

	await syncLecturers(course.id, course.lecturer_refs)

	// Study-plan linking runs outside the transaction to avoid deadlocks: concurrent jobs
	// holding course-write locks contend on InnoDB range locks when UPDATing study_plan_courses.
	// The unique index (idx_plan_courses_unique_lookup) reduces this to a single-row lock,
	// but keeping the step outside also ensures a missing study plan row (race with the study
	// plan scraper) never rolls back the entire course upsert.
	const planEntryCount = await syncStudyPlansFromCourse(course.id, course.ident ?? '', extractYear(course.period), extractSemester(course.period))

	// Flush first: whoever waits for the message reloads the course right away.
	await flushResponseCaches()

	await redis.publish(
		`course:updated:${course.id}`,
		JSON.stringify({
			status: 'done',
			courseId: course.id,
			updatedAt: new Date().toISOString()
		})
	)

	LoggerJobContext.add({
		assessment_method_count: course.assessment_methods?.length ?? 0,
		timetable_unit_count: course.timetable?.length ?? 0,
		study_plan_link_count: planEntryCount
	})
}

/**
 * Upserts lecturers by InSIS person id and replaces this course's lecturer links.
 *
 * Skipped when the payload carries no refs (older scraper builds, or a course page without lecturer links),
 * so existing links are never wiped by a payload that simply lacks the field.
 */
async function syncLecturers(courseId: number, refs: ScraperInSISCourseLecturer[] | undefined): Promise<void> {
	if (!refs || refs.length === 0) return

	// Ascending id order keeps lock order consistent between concurrent course jobs that share lecturers.
	refs = [...refs].sort((a, b) => a.id - b.id)

	await mysql.transaction().execute(async trx => {
		await trx
			.insertInto(LecturerTable._table)
			.values(refs.map(r => ({ id: r.id, name: r.name })))
			.onDuplicateKeyUpdate({ name: sql`VALUES(name)` })
			.execute()

		await trx.deleteFrom(CourseLecturerTable._table).where('course_id', '=', courseId).execute()
		await trx
			.insertInto(CourseLecturerTable._table)
			.values(refs.map(r => ({ course_id: courseId, lecturer_id: r.id, role: r.role })))
			.execute()
	})

	LoggerJobContext.add({ lecturer_ref_count: refs.length })
}

/**
 * Reconciles assessment methods.
 */
async function syncAssessmentMethods(
	trx: Transaction<Database>,
	courseId: number,
	incomingMethods: ScraperInSISCourseAssessmentMethod[],
	hasEnglishPage: boolean
): Promise<void> {
	const stored = hasEnglishPage
		? []
		: await trx.selectFrom(CourseAssessmentTable._table).select(['method', 'method_en']).where('course_id', '=', courseId).execute()
	const storedEnglish = new Map(stored.map(row => [row.method, row.method_en]))

	await trx.deleteFrom(CourseAssessmentTable._table).where('course_id', '=', courseId).execute()

	const rows = buildAssessmentRows(incomingMethods, storedEnglish).map(r => ({ course_id: courseId, ...r }))

	if (rows.length > 0) {
		await trx.insertInto(CourseAssessmentTable._table).values(rows).execute()
	}
}

/**
 * Reconciles timetable units.
 */
async function syncTimetable(trx: Transaction<Database>, courseId: number, incomingUnits: ScraperInSISCourseTimetableUnit[]): Promise<void> {
	// 1. Fetch existing unit IDs for this course
	const existingUnits = await trx.selectFrom(CourseUnitTable._table).select('id').where('course_id', '=', courseId).execute()

	const existingIds = existingUnits.map(u => u.id)

	// 2. Cleanup: Delete existing slots and units
	// We must delete slots first to respect Foreign Key constraints (unless ON DELETE CASCADE is set in DB)
	if (existingIds.length > 0) {
		await trx.deleteFrom(CourseUnitSlotTable._table).where('unit_id', 'in', existingIds).execute()

		await trx.deleteFrom(CourseUnitTable._table).where('id', 'in', existingIds).execute()
	}

	// 3. Recreate: Insert new units and their slots
	for (const incoming of incomingUnits) {
		const unitValues: NewCourseUnit = {
			course_id: courseId,
			lecturer: incoming.lecturer,
			capacity: incoming.capacity,
			note: incoming.note
		}
		const res = await trx.insertInto(CourseUnitTable._table).values(unitValues).executeTakeFirstOrThrow()

		const newUnitId = Number(res.insertId)

		// Insert slots for the new unit
		// We can reuse syncSlotsForUnit, or inline the insert if we want to save the "delete" query inside it
		await syncSlotsForUnit(trx, newUnitId, incoming.slots ?? [])
	}
}

async function syncSlotsForUnit(trx: Transaction<Database>, unitId: number, incomingSlots: ScraperInSISCourseTimetableSlot[]): Promise<void> {
	// We already deleted existing slots in the parent function

	if (incomingSlots.length > 0) {
		const slotRows: NewCourseUnitSlot[] = incomingSlots.map(slot => ({ unit_id: unitId, ...buildSlotShape(slot) }))

		await trx.insertInto(CourseUnitSlotTable._table).values(slotRows).execute()
	}
}

/**
 * Links this course to all study plan editions that list its ident.
 *
 * Plans list idents, while a course row is one ident in one semester, so each plan links to the newest row: an
 * existing link moves only when this course is at least as recent. In December that moves a course taught in both
 * semesters from its winter row to the summer one, which is what students are planning by then.
 */
async function syncStudyPlansFromCourse(courseId: number, courseIdent: string, courseYear: number | null, courseSemester: string | null): Promise<number> {
	const planEntries = await mysql
		.selectFrom(StudyPlanCourseIdentTable._table)
		.select(['study_plan_id', 'group', 'category'])
		.where('course_ident', '=', courseIdent)
		.execute()

	if (planEntries.length === 0) return 0

	const readLinks = () =>
		mysql
			.selectFrom(`${StudyPlanCourseTable._table} as spc`)
			.innerJoin(`${CourseTable._table} as ec`, 'ec.id', 'spc.course_id')
			.select(['spc.study_plan_id', 'spc.course_id', 'ec.year', 'ec.semester'])
			.where('spc.course_ident', '=', courseIdent)
			.execute()

	let links = await readLinks()
	const linkedPlans = new Set(links.map(l => l.study_plan_id))

	const unlinked = planEntries.filter(entry => !linkedPlans.has(entry.study_plan_id))
	if (unlinked.length > 0) {
		await mysql
			.insertInto(StudyPlanCourseTable._table)
			.ignore()
			.values(
				unlinked.map(entry => ({
					study_plan_id: entry.study_plan_id,
					course_id: courseId,
					course_ident: courseIdent,
					group: entry.group,
					category: entry.category
				}))
			)
			.execute()

		// Another job may have linked the other semester of this course meanwhile, and the insert then did nothing.
		links = await readLinks()
	}

	if (courseYear !== null) {
		const score = periodScore(courseYear, courseSemester)
		const listingPlans = new Set(planEntries.map(entry => entry.study_plan_id))
		const outdated = links
			.filter(link => listingPlans.has(link.study_plan_id) && link.course_id !== courseId && score >= periodScore(link.year, link.semester))
			.map(link => link.study_plan_id)

		if (outdated.length > 0) {
			await mysql
				.updateTable(StudyPlanCourseTable._table)
				.set({ course_id: courseId })
				.where('study_plan_id', 'in', outdated)
				.where('course_ident', '=', courseIdent)
				.execute()
		}
	}

	return planEntries.length
}

/**
 * Deletes a course only on the second report in a row. InSIS also answers "does not exist or is not public" for a
 * syllabus that is being edited, and a deleted row takes its timetable and plan links with it.
 */
async function handleNotFound(courseId: number): Promise<void> {
	const key = notFoundKey(courseId)
	const firstSeen = Number(await redis.get(key))

	if (firstSeen && Date.now() - firstSeen >= NOT_FOUND_CONFIRM_MS) {
		await deleteCourse(courseId)
		await redis.del(key)
		return
	}

	if (!firstSeen) await redis.set(key, Date.now(), 'EX', NOT_FOUND_MEMORY_SECONDS)

	LoggerJobContext.add({ not_found_unconfirmed: true })
	await redis.publish(`course:updated:${courseId}`, JSON.stringify({ status: 'not_found', courseId, updatedAt: new Date().toISOString() }))
}

/**
 * Deletes a ghost course and all its child rows when InSIS signals it no longer exists.
 * Runs inside a transaction to maintain referential integrity.
 * No-ops silently when the course is not present in the DB.
 */
async function deleteCourse(courseId: number): Promise<void> {
	const existing = await mysql.selectFrom(CourseTable._table).select('id').where('id', '=', courseId).executeTakeFirst()

	if (!existing) {
		LoggerJobContext.add({ skipped_not_in_db: true })
		return
	}

	await mysql.transaction().execute(async trx => {
		const units = await trx.selectFrom(CourseUnitTable._table).select('id').where('course_id', '=', courseId).execute()

		const unitIds = units.map(u => u.id)

		if (unitIds.length > 0) {
			await trx.deleteFrom(CourseUnitSlotTable._table).where('unit_id', 'in', unitIds).execute()
			await trx.deleteFrom(CourseUnitTable._table).where('id', 'in', unitIds).execute()
		}

		await trx.deleteFrom(CourseAssessmentTable._table).where('course_id', '=', courseId).execute()
		await trx.deleteFrom(StudyPlanCourseTable._table).where('course_id', '=', courseId).execute()
		await trx.deleteFrom(CourseTable._table).where('id', '=', courseId).execute()
	})

	await flushResponseCaches()

	await redis.publish(`course:updated:${courseId}`, JSON.stringify({ status: 'deleted', courseId, updatedAt: new Date().toISOString() }))

	LoggerJobContext.add({ deleted_course_id: courseId })
}
