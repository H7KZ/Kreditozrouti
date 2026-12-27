import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

const page = (file: string) => readFileSync(path.join(import.meta.dirname, '../../../../fixtures', file), 'utf-8')

const pages = {
	course: page('courses/course-1BP403.html'),
	noCourse: page('courses/not-found.html'),
	catalogForm: page('courses/catalog/index.html'),
	catalogList: page('courses/catalog/courses.html'),
	planIndex: page('studyplans/navigation/index.html'),
	planNavigation: page('studyplans/navigation/nav-FIS.html'),
	planList: page('studyplans/navigation/nav-FIS-2024-master-4DS.html'),
	plan: page('studyplans/studyplan-B-AIN1.html'),
	calendarIndex: page('academic-schedules/index.html'),
	calendarFaculty: page('academic-schedules/faculty-FIS.html'),
	calendarEvents: page('academic-schedules/events-FIS-2026.html'),
	timetableIndex: page('faculty-timetables/index.html'),
	timetable: page('faculty-timetables/timetable-FIS.html')
}

function insisPage(method: string | undefined, url: string): string {
	if (url.includes('/syllabus.pl')) return pages.course
	if (url.includes('/harmonogram.pl')) return url.includes('obdobi=') ? pages.calendarEvents : url.includes('?') ? pages.calendarFaculty : pages.calendarIndex
	if (url.includes('/rozvrhy_view.pl')) return url.includes('?') ? pages.timetable : pages.timetableIndex
	if (url.includes('stud_plan=')) return pages.plan
	if (url.includes('poc_obdobi=')) return pages.planList
	if (url.includes('/plany.pl')) return url.includes('fakulta=') ? pages.planNavigation : pages.planIndex
	return method === 'POST' ? pages.catalogList : pages.catalogForm
}

const html = { 'Content-Type': 'text/html; charset=utf-8' }
const LOGIN = '<html><head><title>InSIS - Přihlášení</title></head><body><form><input name="credential_0"></form></body></html>'

const always = (status: number, headers: Record<string, string> = {}, body = '') => ((_req, res) => res.writeHead(status, headers).end(body)) as RequestListener

/** Ways InSIS can answer. */
export const answers = {
	ok: ((req, res) => res.writeHead(200, html).end(insisPage(req.method, req.url ?? ''))) as RequestListener,
	login: always(200, html, LOGIN),
	/** The ordinary page for a course that does not exist or is not public. */
	noCourse: always(200, html, pages.noCourse),
	page: (body: string) => always(200, html, body),
	status: (status: number, headers?: Record<string, string>) => always(status, headers),
	redirectToItself: ((req, res) => res.writeHead(302, { Location: req.url }).end()) as RequestListener,
	/** Sends the headers at once and then a byte now and then, for ever. */
	drip: ((_req, res) => {
		res.writeHead(200, html)
		const timer = setInterval(() => res.write(' '), 50)
		res.on('close', () => clearInterval(timer))
	}) as RequestListener
}

/** Plays InSIS on a local port and counts what reaches it. */
export async function startInSISStub() {
	const stub = {
		baseDomain: '',
		requests: [] as string[],
		answer: answers.ok,
		close: () => server.close()
	}
	const server = createServer((req: IncomingMessage, res: ServerResponse) => {
		stub.requests.push(`${req.method} ${req.url}`)
		req.resume()
		stub.answer(req, res)
	})
	await new Promise<void>(resolve => {
		server.listen(0, '127.0.0.1', resolve)
	})
	stub.baseDomain = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
	return stub
}
