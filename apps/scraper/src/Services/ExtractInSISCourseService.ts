import type {
	ScraperInSISCourse,
	ScraperInSISCourseAssessmentMethod,
	ScraperInSISCourseLecturer,
	ScraperInSISCourseStudyLoad,
	ScraperInSISCourseStudyPlan,
	ScraperInSISCourseTimetableSlot,
	ScraperInSISCourseTimetableUnit,
	ScraperInSISFaculty
} from '@kreditozrouti/types'
import type { CheerioAPI } from 'cheerio'
import { InSISDayValues } from '@kreditozrouti/types'
import * as cheerio from 'cheerio'
import MarkdownService from '@scraper/Services/MarkdownService'
import { cleanText, getRowValueCaseInsensitive, getSectionContent, parseMultiLineCell, sanitizeBodyHtml, serializeValue } from '@scraper/Utils/HTMLUtils'

export interface ScraperInSISCourseEnFields {
	aims_of_the_course_en: string | null
	learning_outcomes_en: string | null
	course_contents_en: string | null
	special_requirements_en: string | null
	literature_required_en: string | null
	literature_recommended_en: string | null
	prerequisites_en: string | null
	recommended_programmes_en: string | null
	required_work_experience_en: string | null
}

/**
 * Part of every course content hash. The API skips a course whose hash it has stored, and the hash covers what was
 * extracted. So raise this when the API stores the same extracted data differently, or stored rows keep the old form.
 */
export const COURSE_EXTRACTOR_VERSION = 3

/**
 * InSIS prints all of these on every syllabus, also beside an empty value. Without one of them the page has another
 * layout, and its values would be read as empty.
 */
const SYLLABUS_LABELS = [
	'Kód předmětu:',
	'Název v jazyce výuky:',
	'Název česky:',
	'Název anglicky:',
	'Počet přidělených ECTS kreditů:',
	'Forma výuky:',
	'Forma ukončení:',
	'Jazyk výuky:',
	'Semestr:',
	'Doporučený typ a ročník studia:',
	'Vyučující:',
	'Omezení pro zápis:',
	'Doporučené doplňky:',
	'Vyžadovaná praxe:',
	'Zaměření předmětu:',
	'Výsledky učení:',
	'Obsah předmětu:',
	'Zvláštní podmínky a podrobnosti:',
	'Literatura:',
	'Způsoby a kritéria hodnocení',
	'Způsob studia'
]

const SCHEDULE_PATTERNS = {
	/** What InSIS prints while a day, time or room is not known. */
	unknown: /^(?:-|\?+)?$/,
	day: new RegExp(`^(?:${InSISDayValues.join('|')})$`),
	date: /^\d{1,2}\.\d{1,2}\.\d{4}$/,
	time: /^(?:[01]?\d|2[0-3]):[0-5]\d ?- ?(?:[01]?\d|2[0-3]):[0-5]\d$/
}

/** The timetable is read by position, so it is only read when exactly these columns are there in this order. */
const TIMETABLE_COLUMNS = ['Den', 'Čas', 'Místnost', 'Typ akce', 'Četnost', 'Vyučující', 'Kapacita', 'Výjimky', 'Poznámka']

/**
 * Extracts course data from InSIS syllabus pages.
 * Returns raw DOM text only - no parsing, no type coercion, no enum interpretation.
 * All transformation happens in ScraperResponseInSISCourseJob.
 */
export default class ExtractInSISCourseService {
	/**
	 * Extracts course ID from a syllabus URL.
	 */
	static extractIdFromUrl(url: string): number | null {
		const match = /[?&;]predmet=(\d+)/.exec(url)
		return match ? parseInt(match[1], 10) : null
	}

	/**
	 * Extracts course ID from HTML form input.
	 */
	static extractIdFromHtml(html: string): number | null {
		const $ = cheerio.load(html)
		const idInput = $('input[name="predmet"]').attr('value')
		return idInput ? parseInt(idInput, 10) : null
	}

	/**
	 * Returns true when InSIS reports that the course does not exist
	 * or its syllabus is not publicly accessible.
	 */
	static isNotFound(html: string): boolean {
		const $ = cheerio.load(html)
		return $('div.text')
			.toArray()
			.some(el => $(el).text().replace(/\s+/g, ' ').includes('neexistuje nebo jeho sylabus není veřejně přístupný'))
	}

	/** The labels a syllabus always has and this page has not. */
	static missingLabels(html: string): string[] {
		const $ = cheerio.load(html)
		const cells = $('td')
			.not(':has(table)')
			.toArray()
			.map(el => cleanText($(el).text()).toLowerCase())
		return SYLLABUS_LABELS.filter(label => !cells.some(cell => cell.startsWith(label.toLowerCase())))
	}

	/**
	 * Main extraction method - parses complete course data from syllabus page.
	 */
	static extract(html: string, url: string): ScraperInSISCourse {
		const $ = cheerio.load(html)
		sanitizeBodyHtml($)

		const id = this.resolveId($, url)
		const basicInfo = this.extractBasicInfo($)
		const period = this.extractPeriod($)
		const faculty = this.extractFaculty($)
		const levelInfo = this.extractLevelAndYear($)
		const people = this.extractPeople($)
		const syllabus = this.extractSyllabusContent($)
		const assessmentMethods = this.extractAssessmentMethods($)
		const timetable = this.extractTimetable($)
		const plans = this.extractStudyPlans($)
		const studyLoad = this.extractStudyLoad($)
		const auditInfo = this.extractAuditInfo($)

		return {
			id,
			url,
			url_id: this.extractIdFromUrl(url),
			...basicInfo,
			period,
			faculty,
			...levelInfo,
			lecturers: people.lecturers,
			guarantors: people.guarantors,
			lecturer_refs: people.refs,
			...syllabus,
			assessment_methods: assessmentMethods,
			timetable,
			study_plans: plans,
			study_load: studyLoad.length > 0 ? studyLoad : null,
			last_modified_date: auditInfo.last_modified_date,
			last_modified_by: auditInfo.last_modified_by,
			aims_of_the_course_en: null,
			learning_outcomes_en: null,
			course_contents_en: null,
			special_requirements_en: null,
			literature_required_en: null,
			literature_recommended_en: null,
			prerequisites_en: null,
			recommended_programmes_en: null,
			required_work_experience_en: null,
			content_hash_cs: null,
			content_hash_en: null
		}
	}

	private static resolveId($: CheerioAPI, url: string): number {
		const idInput = $('input[name="predmet"]').attr('value')
		if (idInput) return parseInt(idInput, 10)

		const urlId = this.extractIdFromUrl(url)
		if (urlId !== null) return urlId

		throw new Error('Course ID not found in the HTML content or URL.')
	}

	private static extractBasicInfo($: CheerioAPI) {
		const ident = getRowValueCaseInsensitive($, 'Kód předmětu:')
		const title_cs = getRowValueCaseInsensitive($, 'Název česky:')
		const title_en = getRowValueCaseInsensitive($, 'Název anglicky:')
		const title = getRowValueCaseInsensitive($, 'Název v jazyce výuky:')
		const ects = getRowValueCaseInsensitive($, 'Počet přidělených ECTS kreditů:')
		const mode_of_delivery = getRowValueCaseInsensitive($, 'Forma výuky:')
		const mode_of_completion = getRowValueCaseInsensitive($, 'Forma ukončení:')
		const languages = getRowValueCaseInsensitive($, 'Jazyk výuky:')

		return { ident, title, title_cs, title_en, ects, mode_of_delivery, mode_of_completion, languages }
	}

	private static extractPeriod($: CheerioAPI): string | null {
		return getRowValueCaseInsensitive($, 'Semestr:')
	}

	private static extractFaculty($: CheerioAPI): ScraperInSISFaculty {
		// InSIS dropped the `#titulek` heading in November 2026; the page <title> carries the same
		// "Sylabus předmětu 4IT101 - Title (FIS - ZS 2026/2027)" text, so it is the fallback.
		const headerText = ($('#titulek h1').text() || $('title').first().text() || '').trim()
		const bracketMatch = /\(([^)]+)\)\s*$/.exec(headerText)

		if (!bracketMatch) return { ident: null, title: null }

		const facultyIdent = bracketMatch[1].replace(/\s+/g, ' ').trim().split(' - ')[0]

		return { ident: facultyIdent || null, title: null }
	}

	private static extractLevelAndYear($: CheerioAPI) {
		const raw = getRowValueCaseInsensitive($, 'Doporučený typ a ročník studia:')
		return { level: raw, year_of_study: raw }
	}

	private static extractPeople($: CheerioAPI): { lecturers: string | null; guarantors: string | null; refs: ScraperInSISCourseLecturer[] } {
		const lecturers: string[] = []
		const guarantors: string[] = []
		const refs = new Map<number, ScraperInSISCourseLecturer>()
		const lecturersCell = $('td')
			.filter((_, el) => cleanText($(el).text()).includes('Vyučující:'))
			.next('td')

		if (lecturersCell.length) {
			lecturersCell.find('a').each((_, el) => {
				const name = cleanText($(el).text())
				if (!name) return
				const sibling = (el as { nextSibling: { nodeValue?: string | null } | null }).nextSibling
				const nextText = sibling?.nodeValue ?? ''
				// InSIS lists every role of a person in one bracket, e.g. "(cvičící, garant, zkoušející)".
				const roles = (/\(([^)]*)\)/.exec(nextText)?.[1] ?? '').split(',').map(cleanText)
				const isGuarantor = roles.includes('garant')
				const role = isGuarantor ? 'guarantor' : 'lecturer'
				if (isGuarantor) guarantors.push(name)
				if (!isGuarantor || roles.length > 1) lecturers.push(name)

				const personId = /clovek\.pl\?id=(\d+)/.exec($(el).attr('href') ?? '')?.[1]
				if (personId) {
					const id = parseInt(personId, 10)
					// A person listed twice keeps the guarantor role
					if (!refs.has(id) || role === 'guarantor') refs.set(id, { id, name, role })
				}
			})

			if (lecturers.length === 0 && guarantors.length === 0) {
				const cell = lecturersCell.get(0)
				if (cell) lecturers.push(...parseMultiLineCell($, cell))
			}
		}

		return {
			lecturers: lecturers.length > 0 ? lecturers.join('|') : null,
			guarantors: guarantors.length > 0 ? guarantors.join('|') : null,
			refs: [...refs.values()]
		}
	}

	private static extractSyllabusContent($: CheerioAPI) {
		const prerequisites = getRowValueCaseInsensitive($, 'Omezení pro zápis:')
		const recommended_programmes = getRowValueCaseInsensitive($, 'Doporučené doplňky:')
		const required_work_experience = getRowValueCaseInsensitive($, 'Vyžadovaná praxe:')
		const aims_of_the_course = getSectionContent($, 'Zaměření předmětu:')
		const learning_outcomes = getSectionContent($, 'Výsledky učení:')
		const course_contents = getSectionContent($, 'Obsah předmětu:')
		const special_requirements =
			getSectionContent($, 'Zvláštní podmínky a podrobnosti:') ?? getRowValueCaseInsensitive($, 'Zvláštní podmínky a podrobnosti:')

		const literature = this.extractLiterature($, { section: 'Literatura:', required: 'Základní:', recommended: 'Doporučená:' })

		return {
			prerequisites,
			recommended_programmes,
			required_work_experience,
			aims_of_the_course,
			learning_outcomes,
			course_contents,
			special_requirements,
			literature_required: literature.required,
			literature_recommended: literature.recommended
		}
	}

	/**
	 * InSIS prints one table with the headings in rows of their own, each followed by its books. Books in front of any
	 * heading count as required.
	 */
	private static extractLiterature(
		$: CheerioAPI,
		labels: { section: string; required: string; recommended: string }
	): { required: string | null; recommended: string | null } {
		const cell = $('td')
			.filter((_, el) => cleanText($(el).text()) === labels.section)
			.first()
			.parent('tr')
			.next('tr')
			.children('td')
		const rows = cell.children('table').find('> tbody > tr').toArray()
		if (rows.length === 0) return { required: MarkdownService.formatCheerioElementToMarkdown(cell).trim() || null, recommended: null }

		const parts: Record<'required' | 'recommended', string[]> = { required: [], recommended: [] }
		let part: keyof typeof parts = 'required'
		for (const row of rows) {
			const text = cleanText($(row).text())
			if (text === labels.required) part = 'required'
			else if (text === labels.recommended) part = 'recommended'
			else parts[part].push($(row).children('td').html() ?? '')
		}
		const toMarkdown = (cells: string[]) => MarkdownService.formatCheerioElementToMarkdown(cheerio.load(cells.join('<br>'))('body')).trim() || null
		return { required: toMarkdown(parts.required), recommended: toMarkdown(parts.recommended) }
	}

	static extractEnglishFields(html: string): ScraperInSISCourseEnFields {
		const $ = cheerio.load(html)
		sanitizeBodyHtml($)

		const prerequisites_en = getRowValueCaseInsensitive($, 'Prerequisites and co-requisites:')
		const recommended_programmes_en = getRowValueCaseInsensitive($, 'Recommended optional programme components:')
		const required_work_experience_en = getRowValueCaseInsensitive($, 'Work placement:')
		const aims_of_the_course_en = getSectionContent($, 'Aims of the course:')
		const learning_outcomes_en = getSectionContent($, 'Learning outcomes and competences:')
		const course_contents_en = getSectionContent($, 'Course contents:')
		const special_requirements_en =
			getSectionContent($, 'Special requirements and details:') ?? getRowValueCaseInsensitive($, 'Special requirements and details:')

		const literature = this.extractLiterature($, { section: 'Reading:', required: 'Basic:', recommended: 'Recommended:' })

		return {
			aims_of_the_course_en,
			learning_outcomes_en,
			course_contents_en,
			special_requirements_en,
			literature_required_en: literature.required,
			literature_recommended_en: literature.recommended,
			prerequisites_en,
			recommended_programmes_en,
			required_work_experience_en
		}
	}

	/**
	 * Null means the section could not be read. InSIS closes the table with a total even when it lists no methods, so an
	 * empty list is only reported when that row is there and no other row was unreadable.
	 */
	private static extractAssessmentMethods($: CheerioAPI): ScraperInSISCourseAssessmentMethod[] | null {
		const methods: ScraperInSISCourseAssessmentMethod[] = []
		let hasTotal = false
		let hasUnreadableRow = false

		const headerRow = $('td')
			.filter((_, el) => cleanText($(el).text()).includes('Způsoby a kritéria hodnocení'))
			.parent('tr')

		if (!headerRow.length) return null

		const table = headerRow.next('tr').find('table')
		table.find('tbody tr').each((_, row) => {
			const cols = $(row).find('td')
			if (cols.length < 2) return

			const method = cleanText($(cols[0]).text()) || cleanText($(cols[1]).text())
			const valText = cleanText($(cols).last().text())

			if (method.toLowerCase().includes('celkem')) {
				hasTotal = true
			} else if (method && valText) {
				methods.push({
					method: serializeValue(method),
					method_en: null,
					weight: serializeValue(valText)
				})
			} else if (method || valText) {
				hasUnreadableRow = true
			}
		})

		return methods.length > 0 || (hasTotal && !hasUnreadableRow) ? methods : null
	}

	/**
	 * Extracts assessment method names from the EN (jazyk=3) page.
	 * Returns names in row order, to be zipped with CS assessment_methods by index.
	 */
	static extractEnglishAssessmentMethods(html: string): string[] {
		const $ = cheerio.load(html)
		sanitizeBodyHtml($)
		const names: string[] = []

		const headerRow = $('td')
			.filter((_, el) => {
				const text = cleanText($(el).text()).toLowerCase()
				return text.includes('assessment') || text.includes('hodnocení')
			})
			.parent('tr')

		if (!headerRow.length) return names

		const table = headerRow.next('tr').find('table')
		table.find('tbody tr').each((_, row) => {
			const cols = $(row).find('td')
			if (cols.length < 2) return

			const method = cleanText($(cols[0]).text()) || cleanText($(cols[1]).text())
			if (method && !method.toLowerCase().includes('celkem') && !method.toLowerCase().includes('total')) {
				const name = serializeValue(method)
				if (name) names.push(name)
			}
		})

		return names
	}

	/**
	 * InSIS prints the section on every syllabus and says so in one wide cell when nothing is scheduled. Anything else, a
	 * missing section, other columns, a row of another width or a day or time written in an unknown way, is null: the
	 * layout changed, and what was stored must not be read as cancelled or as classes without a time.
	 */
	private static extractTimetable($: CheerioAPI): ScraperInSISCourseTimetableUnit[] | null {
		const header = $('td, b, strong')
			.filter((_, el) => cleanText($(el).text()).includes('Periodické rozvrhové akce'))
			.last()

		if (!header.length) return null

		const table = header.closest('tr').next('tr').find('table')
		if (!table.length) return null

		const columns = table
			.find('th')
			.toArray()
			.map(el => cleanText($(el).text()))
		if (columns.join('|') !== TIMETABLE_COLUMNS.join('|')) return null

		const rows = table
			.find('tbody tr')
			.toArray()
			.map(row => $(row).find('td'))
		if (rows.length === 1 && rows[0].length === 1) return []
		if (rows.length === 0 || rows.some(cols => cols.length !== TIMETABLE_COLUMNS.length)) return null
		if (!rows.every(cols => this.hasReadableTimes($, cols.toArray()))) return null

		return rows.map(cols => this.processTimetableRow($, cols as any)).filter(unit => unit !== null)
	}

	private static hasReadableTimes($: CheerioAPI, [dayOrDates, times]: unknown[]): boolean {
		const { unknown, day, date, time } = SCHEDULE_PATTERNS
		return (
			parseMultiLineCell($, dayOrDates).every(text => unknown.test(text) || day.test(text) || date.test(text)) &&
			parseMultiLineCell($, times).every(text => unknown.test(text) || time.test(text))
		)
	}

	private static processTimetableRow($: CheerioAPI, cols: cheerio.Cheerio<Element>): ScraperInSISCourseTimetableUnit | null {
		const colElements = cols.toArray()

		const dayOrDates = parseMultiLineCell($, colElements[0])
		const times = parseMultiLineCell($, colElements[1])
		const locations = parseMultiLineCell($, colElements[2])
		const types = parseMultiLineCell($, colElements[3])
		const frequencies = parseMultiLineCell($, colElements[4])
		const lecturer = cleanText($(colElements[5] as any).text())
		const capacity = parseInt(cleanText($(colElements[6] as any).text()), 10)
		const noteText = cleanText($(colElements[8] as any).text())

		if (dayOrDates.length === 0) return null

		const maxRows = Math.max(dayOrDates.length, times.length, locations.length)

		const slots = new Set<ScraperInSISCourseTimetableSlot>()

		for (let i = 0; i < maxRows; i++) {
			const currentDayOrDate = dayOrDates[i] ?? dayOrDates[0] ?? ''
			const currentTime = times[i] ?? times[0] ?? ''
			const currentLocation = locations[i] ?? locations[0] ?? ''
			const currentType = types[i] ?? types[0] ?? ''
			const currentFreq = frequencies[i] ?? frequencies[0] ?? ''

			const slot = this.createTimetableSlot(currentDayOrDate, currentTime, currentLocation, currentType, currentFreq)
			slots.add(slot)
		}

		return {
			lecturer: serializeValue(lecturer),
			capacity: Number.isNaN(capacity) ? null : capacity,
			note: serializeValue(noteText === '-' ? null : noteText),
			// An icon, whose text opens only for people signed in to InSIS.
			has_exceptions: $(colElements[7] as any).find('[title="Výjimky"]').length > 0,
			slots: Array.from(slots)
		}
	}

	private static createTimetableSlot(dayOrDate: string, time: string, location: string, type: string, frequency: string): ScraperInSISCourseTimetableSlot {
		const [time_from, time_to] = time.includes('-') ? time.split('-').map(t => t.trim()) : ['', '']
		const isDate = SCHEDULE_PATTERNS.date.test(dayOrDate)

		return {
			type: serializeValue(type),
			frequency: serializeValue(frequency) || (isDate ? 'single' : null),
			date: isDate ? serializeValue(dayOrDate) : null,
			day: !isDate ? serializeValue(dayOrDate) : null,
			time_from: serializeValue(time_from),
			time_to: serializeValue(time_to),
			location: serializeValue(location)
		}
	}

	private static extractAuditInfo($: CheerioAPI): {
		last_modified_by: string | null
		last_modified_date: string | null
	} {
		const bodyText = $('body').text().replace(/\s+/g, ' ')
		const match = /Poslední změnu provedla? (.*?)(?: dne | )(\d{1,2}\. \d{1,2}\. \d{4})/.exec(bodyText)

		if (!match) return { last_modified_by: null, last_modified_date: null }

		return {
			last_modified_by: serializeValue(match[1].trim()),
			last_modified_date: serializeValue(match[2].trim())
		}
	}

	private static extractStudyLoad($: CheerioAPI): ScraperInSISCourseStudyLoad[] {
		const result: ScraperInSISCourseStudyLoad[] = []

		const headerRow = $('td')
			.filter((_, el) => {
				const text = cleanText($(el).text())
				return text.includes('Způsob studia') || text.includes('studijní zátěž') || text.includes('Studijní zátěž')
			})
			.parent('tr')

		if (!headerRow.length) return result

		const table = headerRow.next('tr').find('table')
		if (!table.length) return result

		table.find('tbody tr, tr').each((_, row) => {
			const cols = $(row).find('td')
			if (cols.length < 2) return

			const activity = cleanText($(cols[0]).text())
			const valText = cleanText($(cols[1]).text())

			if (!activity || activity.toLowerCase().includes('celkem')) return
			// The header row uses plain cells too: "Druh" | "Prezenční studium"
			if (activity === 'Druh') return

			if (valText) {
				result.push({
					activity: serializeValue(activity)!,
					hours: serializeValue(valText)
				})
			}
		})

		return result
	}

	/**
	 * Extracts study plan references from the course detail tables.
	 * Returns raw group code and raw period text - parsed by the API job.
	 */
	private static extractStudyPlans($: CheerioAPI): ScraperInSISCourseStudyPlan[] {
		const seen = new Set<string>()
		const result: ScraperInSISCourseStudyPlan[] = []

		const tables = $('table.detailni_ramecek').filter((_, el) => {
			const text = $(el).find('th').text()
			return text.includes('Kód programu') && text.includes('Skupina') && text.includes('Období')
		})

		tables.each((_, table) => {
			let lastFaculty: string | null = null

			$(table)
				.find('tbody tr')
				.each((_, row) => {
					const cells = $(row).find('td')
					if (cells.length < 4) return

					let codeIndex = 0
					let formIndex = 1
					let groupIndex = 2
					let periodIndex = 3

					if (cells.length === 5) {
						codeIndex = 1
						formIndex = 2
						groupIndex = 3
						periodIndex = 4
						lastFaculty = cleanText($(cells[0]).text())
					}

					const planIdent = cleanText($(cells[codeIndex]).text())
					const modeOfStudy = cleanText($(cells[formIndex]).text())
					const groupCode = cleanText($(cells[groupIndex]).text())
					const periodRaw = $(cells[periodIndex]).html()

					if (!planIdent || !periodRaw) return

					const periods = periodRaw
						.split('<br>')
						.map(p => cleanText(cheerio.load(p).text()))
						.filter(p => p)

					for (const period of periods) {
						if (!period) continue

						const key = `${planIdent}|${period}|${groupCode}|${lastFaculty}`
						if (seen.has(key)) continue
						seen.add(key)

						result.push({
							ident: serializeValue(planIdent),
							facultyIdent: serializeValue(lastFaculty),
							period: serializeValue(period),
							mode_of_study: serializeValue(modeOfStudy),
							group_code: serializeValue(groupCode)
						})
					}
				})
		})

		return result
	}
}
