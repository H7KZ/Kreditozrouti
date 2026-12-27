import type { Day, MCPCourse, MCPCourseUnit, MCPFaculty, MCPStudyPlanDetail } from '@kreditozrouti/types'
import type { Catalogue, CourseKey, CourseMatch } from '@mcp/Catalogue/Catalogue'
import { scheduledDay, splitLevels } from '@kreditozrouti/core/domain'
import { fold } from '@mcp/Courses/CourseSearch'

type Kind = 'lecture' | 'exercise'
type Time = [when: Day | string, from: string, to: string, weeks?: 'odd_week' | 'even_week']

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

let nextSlotId = 1

/** A class; a time on a date like `03.03.2027` is a single meeting. */
export function unit(id: number, type: Kind, ...times: Time[]): MCPCourseUnit {
	return {
		id,
		course_id: 0,
		lecturer: 'Jana Nováková',
		capacity: 25,
		note: null,
		slots: times.map(([when, from, to, weeks]) => {
			const isDate = when.includes('.')
			return {
				id: nextSlotId++,
				unit_id: id,
				type,
				frequency: isDate ? 'single' : (weeks ?? 'weekly'),
				date: isDate ? when : null,
				day: isDate ? null : (when as Day),
				time_from: minutes(from),
				time_to: minutes(to),
				location: 'NB 169'
			}
		})
	}
}

/** A class InSIS lists without a time. */
export function untimedUnit(id: number, type: Kind): MCPCourseUnit {
	const { slots, ...rest } = unit(id, type, ['monday', '08:00', '09:00'])
	return { ...rest, slots: slots.map(slot => ({ ...slot, day: null, time_from: null, time_to: null })) }
}

export function course(id: number, ident: string, title: string, fields: Partial<MCPCourse> = {}): MCPCourse {
	return {
		id,
		url: `https://insis.vse.cz/katalog/syllabus.pl?predmet=${id}`,
		last_scraped_at: '2026-12-20T10:00:00.000Z',
		faculty_id: 'FIS',
		ident,
		title,
		title_cs: title,
		title_en: null,
		aims_of_the_course: 'Aims',
		aims_of_the_course_en: null,
		learning_outcomes: 'Outcomes',
		learning_outcomes_en: null,
		course_contents: 'Contents',
		course_contents_en: null,
		literature_required: 'Literature',
		literature_recommended: null,
		special_requirements: null,
		prerequisites: null,
		blocked_by_course_idents: null,
		blocked_by_mode: null,
		excluded_after_course_idents: null,
		concurrent_exclusion_idents: null,
		recommended_before_course_idents: null,
		ects: 5,
		mode_of_delivery: 'in_person',
		mode_of_completion: 'exam',
		languages: 'czech',
		level: 'bakalářský',
		year_of_study: null,
		semester: 'LS',
		year: 2026,
		faculty: { id: 'FIS', title: 'Fakulta informatiky a statistiky' },
		units: [],
		assessments: [],
		...fields
	}
}

/** The catalogue without a database. It understands the filters the tools send, so a filter that gets lost shows. */
export class MemoryCatalogue implements Catalogue {
	constructor(
		private readonly all: readonly MCPCourse[],
		private readonly plans: readonly MCPStudyPlanDetail[] = []
	) {}

	findCourseIds(match: CourseMatch): Promise<number[]> {
		const includes = <T>(wanted: readonly T[] | undefined, value: T) => !wanted?.length || wanted.includes(value)
		const planCodes = this.plans
			.filter(plan => match.study_plan_ids?.includes(plan.id))
			.flatMap(plan => plan.courses.filter(entry => includes(match.categories, entry.category)).map(entry => entry.course_ident))
		const found = this.all.filter(
			each =>
				includes(match.semesters, each.semester!) &&
				includes(match.years, each.year!) &&
				includes(match.faculty_ids, each.faculty_id!) &&
				includes(match.languages, each.languages!) &&
				(!match.levels || splitLevels(each.level).some(level => match.levels!.includes(level))) &&
				includes(match.ects, each.ects!) &&
				includes(match.mode_of_completions, each.mode_of_completion ?? 'not_stated') &&
				includes(match.idents, each.ident) &&
				(!match.study_plan_ids || planCodes.includes(each.ident)) &&
				(!match.title || fold(`${each.title_cs} ${each.title_en} ${each.ident}`).includes(fold(match.title))) &&
				// The real search drops a text without two letters in a row and then matches everything.
				(!match.search ||
					!/[\p{L}\d]{2}/u.test(match.search) ||
					fold(`${each.title_cs} ${each.title_en} ${each.aims_of_the_course}`).includes(fold(match.search))) &&
				(!match.include_times ||
					each.units.some(({ slots }) =>
						slots.some(slot =>
							match.include_times!.some(
								time =>
									scheduledDay({ day: slot.day ?? undefined, date: slot.date ?? undefined }) === time.day &&
									slot.time_from! < time.time_to &&
									slot.time_to! > time.time_from
							)
						)
					))
		)
		return Promise.resolve(found.map(each => each.id))
	}

	keysByIds(ids: readonly number[]): Promise<CourseKey[]> {
		return Promise.resolve(ids.flatMap(id => this.all.filter(each => each.id === id)).map(each => this.key(each)))
	}

	keysByCodes(codes: readonly string[]): Promise<CourseKey[]> {
		return Promise.resolve(this.all.filter(each => codes.includes(each.ident)).map(each => this.key(each)))
	}

	courses(ids: readonly number[]): Promise<MCPCourse[]> {
		return Promise.resolve(ids.flatMap(id => this.all.filter(each => each.id === id)))
	}

	semesters() {
		return Promise.resolve([...new Map(this.all.map(({ semester, year }) => [`${semester}${year}`, { semester: semester!, year: year! }])).values()])
	}

	faculties(): Promise<MCPFaculty[]> {
		return Promise.resolve([
			{ id: 'FFU', title: 'Fakulta financí a účetnictví' },
			{ id: 'FIS', title: 'Fakulta informatiky a statistiky' }
		])
	}

	studyPlans() {
		return Promise.resolve([...this.plans])
	}

	studyPlan(id: number) {
		return Promise.resolve(this.plans.find(plan => plan.id === id) ?? null)
	}

	private key({ id, ident, title_cs, title_en, faculty_id, level, mode_of_completion, languages, ects, semester, year, units }: MCPCourse): CourseKey {
		return {
			id,
			ident,
			title_cs,
			title_en,
			faculty_id,
			level,
			mode_of_completion,
			languages,
			ects,
			period: { semester: semester!, year: year! },
			has_classes: units.length > 0,
			has_times: units.some(({ slots }) => slots.some(slot => (slot.day ?? slot.date) !== null && slot.time_from !== null))
		}
	}
}
