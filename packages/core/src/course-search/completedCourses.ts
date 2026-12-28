import type { CoursesFilter, Database } from '@kreditozrouti/types'
import type { Kysely } from 'kysely'
import { CourseTable } from '@kreditozrouti/types'

interface ConditionsRow {
	id: number
	ident: string
	required_course_groups: string[][] | null
	excluded_after_course_idents: string[] | null
}

/** Ids of the courses that are done, may not follow a done one, or need one that is missing. One of each required group is enough. */
export function findClosedCourses(courses: Iterable<ConditionsRow>, completed: readonly string[]): number[] {
	const done = new Set(completed.map(ident => ident.toUpperCase()))
	const isDone = (ident: string) => done.has(ident.toUpperCase())
	const closed: number[] = []
	for (const { id, ident, required_course_groups, excluded_after_course_idents } of courses) {
		const isMissingOne = required_course_groups?.some(group => !group.some(isDone))
		if (isDone(ident) || isMissingOne || excluded_after_course_idents?.some(isDone)) closed.push(id)
	}
	return closed
}

/** Compared here and not by MySQL, which would read the conditions of every course again for each count next to the filters. */
export async function loadClosedCourses(db: Kysely<Database>, filters: Partial<CoursesFilter>, completed: readonly string[]): Promise<number[]> {
	const rows = await db
		.selectFrom(`${CourseTable._table} as c`)
		.select(['c.id', 'c.ident', 'c.required_course_groups', 'c.excluded_after_course_idents'])
		.where(eb =>
			eb.or([eb('c.ident', 'in', completed), eb('c.required_course_groups', 'is not', null), eb('c.excluded_after_course_idents', 'is not', null)])
		)
		.$if(!!filters.ids?.length, q => q.where('c.id', 'in', filters.ids!))
		.$if(!!filters.semesters?.length, q => q.where('c.semester', 'in', filters.semesters!))
		.$if(!!filters.years?.length, q => q.where('c.year', 'in', filters.years!))
		.execute()
	return findClosedCourses(rows, completed)
}
