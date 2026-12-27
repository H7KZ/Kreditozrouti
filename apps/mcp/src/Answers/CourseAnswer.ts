import type { ClassOption } from '@kreditozrouti/core/domain'
import type { CourseUnitType, MCPCourse, TimeSelection } from '@kreditozrouti/types'
import { classOptions, splitLevels } from '@kreditozrouti/core/domain'
import { describeConditions } from '@mcp/Answers/Conditions'
import { compareByWeek, describeMeetings, groupMeetings, meetsWithin } from '@mcp/Answers/Meetings'
import { describeSemester, shortSemester } from '@mcp/Answers/Semester'

/** Said wherever a capacity is, because the number reads as free seats. */
export const CAPACITY_NOTE = 'capacity_total is the size of the group. Free seats are not in this data: only InSIS shows them.'

/** Said of a class with exceptions, because InSIS does not say publicly what they are. */
export const EXCEPTIONS_NOTE =
	'InSIS lists exceptions to these times, which are not in this data. The student sees them in InSIS after signing in, on the course page in the column "Výjimky" of the timetable.'

export const NO_TIMES = 'no times in our data (this does not mean it has no classes)'

/** Link to the InSIS page of a record; undefined for an address that does not lead there. */
export function insisUrl(stored: string): string | undefined {
	const url = URL.canParse(stored) ? new URL(stored) : null
	return url?.protocol === 'https:' && url.hostname === 'insis.vse.cz' ? url.href : undefined
}

/** Day of the last read from InSIS. */
export function dataFrom(course: MCPCourse): string {
	return course.last_scraped_at?.slice(0, 10) ?? 'unknown'
}

/** Oldest and newest age of the courses in an answer. */
export function dataFromAll(courses: readonly MCPCourse[]): string {
	const dates = [...new Set(courses.map(dataFrom))].sort()
	const [first, last] = [dates[0], dates.at(-1)]
	if (!first) return 'unknown'
	return `read from InSIS ${first === last ? `on ${first}` : `between ${first} and ${last}`}`
}

function semesterOf(course: MCPCourse) {
	return course.semester && course.year != null ? { semester: course.semester, year: course.year } : null
}

/** Times of one kind that are listed in a summary before the rest is only counted. */
const SUMMARY_TIMES = 5

/** Times of the classes by kind. Classes in the wanted windows come first, so cutting the list never hides them. */
function summarizeTimes(course: MCPCourse, wanted: readonly TimeSelection[]): Partial<Record<CourseUnitType, string>> | string {
	const times: Partial<Record<CourseUnitType, string>> = {}
	for (const [kind, options] of classOptions(course)) {
		const sorted = [...options].sort((a, b) => Number(meetsWithin(b, wanted)) - Number(meetsWithin(a, wanted)) || compareByWeek(a, b))
		const lines = [...new Set(sorted.filter(option => option.meetings.length > 0).map(option => describeMeetings(option.meetings, 1).join(' + ')))]
		const more = lines.length - SUMMARY_TIMES
		times[kind] = lines.length === 0 ? 'time not published' : lines.slice(0, SUMMARY_TIMES).join(' | ') + (more > 0 ? ` | ${more} more` : '')
	}
	return Object.keys(times).length > 0 ? times : NO_TIMES
}

/** What is needed to choose a course from a list. */
export function summarizeCourse(course: MCPCourse, wanted: readonly TimeSelection[] = []) {
	const period = semesterOf(course)
	const conditions = describeConditions(course)
	return {
		id: course.id,
		ident: course.ident,
		title_cs: course.title_cs ?? course.title,
		title_en: course.title_en,
		semester: period && shortSemester(period),
		ects: course.ects,
		completion: course.mode_of_completion ?? 'not stated in our data',
		languages: course.languages?.split('|') ?? [],
		level: splitLevels(course.level),
		faculty_id: course.faculty_id,
		times: summarizeTimes(course, wanted),
		...(conditions.length > 0 && { conditions })
	}
}

/** One class of a course, the thing a student registers. */
export function describeClass(course: MCPCourse, option: ClassOption) {
	const unit = course.units.find(({ id }) => id === option.unitId)
	return {
		unit_id: option.unitId,
		kind: option.unitType,
		capacity_total: unit?.capacity ?? null,
		...(unit?.note && { note: unit.note }),
		...(unit?.has_exceptions && { exceptions: EXCEPTIONS_NOTE }),
		meetings: option.meetings.length > 0 ? groupMeetings(option.meetings) : 'time not published'
	}
}

/** Everything about one course. The long texts are left out unless asked for. */
export function describeCourse(course: MCPCourse, withSyllabus: boolean) {
	const period = semesterOf(course)
	const classes = [...classOptions(course).values()].flat().map(option => describeClass(course, option))
	const text = (cs: string | null, en: string | null) => cs ?? en
	return {
		id: course.id,
		ident: course.ident,
		title_cs: course.title_cs ?? course.title,
		title_en: course.title_en,
		semester: period && describeSemester(period),
		data_from: dataFrom(course),
		insis_url: insisUrl(course.url),
		ects: course.ects,
		completion: course.mode_of_completion ?? 'not stated in our data',
		languages: course.languages?.split('|') ?? [],
		level: splitLevels(course.level),
		mode_of_delivery: course.mode_of_delivery,
		faculty: course.faculty,
		conditions: describeConditions(course),
		conditions_text: course.prerequisites,
		assessment: course.assessments.map(({ method, method_en, weight }) => ({ method: method_en ?? method, weight_percent: weight })),
		capacity_note: CAPACITY_NOTE,
		classes: classes.length > 0 ? classes : NO_TIMES,
		aims: text(course.aims_of_the_course, course.aims_of_the_course_en),
		special_requirements: course.special_requirements,
		...(withSyllabus
			? {
					learning_outcomes: text(course.learning_outcomes, course.learning_outcomes_en),
					contents: text(course.course_contents, course.course_contents_en),
					literature_required: course.literature_required,
					literature_recommended: course.literature_recommended
				}
			: { more: 'Contents, learning outcomes and literature: call vse_get_course again with include_syllabus true.' })
	}
}
