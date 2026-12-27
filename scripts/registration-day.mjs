// Plays the first minutes of a course registration against a local stack: students arrive at a steady rate and each walks
// through what the web app sends (entry wizard, course list, filters, conflicts, optimizer, share, calendar).
// Arrivals do not wait for slow answers, as real students do not. Prints latency and failures per step and per second.
//
//   node scripts/registration-day.mjs --base http://localhost:46080 --rate 5 --seconds 40
//
//   --rate N        students arriving per second
//   --seconds N     how long they keep arriving
//   --think MS      mean pause between two actions (default 1500)
//   --direct URL    send api calls straight to the api containers with one made-up address per student, so per-address
//                   limits see many visitors: run it inside the stack's network with --direct http://api
//   --json FILE     also write the summary as JSON
//
// It refuses any host that is not local, because it is an attack on anything else.
import dns from 'node:dns/promises'
import fs from 'node:fs'
import http from 'node:http'
import { parseArgs } from 'node:util'

const { values: args } = parseArgs({
	options: {
		base: { type: 'string', default: 'http://localhost:46080' },
		rate: { type: 'string', default: '5' },
		seconds: { type: 'string', default: '40' },
		think: { type: 'string', default: '1500' },
		direct: { type: 'string' },
		json: { type: 'string' }
	}
})

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', 'traefik', 'api'])
const base = new URL(args.base)
const direct = args.direct ? new URL(args.direct) : null
for (const url of [base, direct]) {
	if (url && !LOCAL_HOSTS.has(url.hostname)) throw new Error(`Only local stacks may be loaded, not ${url.hostname}`)
}

const RATE = Number(args.rate)
const SECONDS = Number(args.seconds)
const THINK_MS = Number(args.think)
/** The web app gives up after this long. */
const CLIENT_TIMEOUT_MS = 10_000

const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity })
const directHosts = direct ? (await dns.lookup(direct.hostname, { all: true, family: 4 })).map(entry => entry.address) : []
const startedAt = Date.now()
const samples = []
let nextHost = 0

const random = max => Math.floor(Math.random() * max)
const pick = list => list[random(list.length)]
const pause = () => new Promise(resolve => setTimeout(resolve, THINK_MS * (0.4 + 1.2 * Math.random())))

function request(step, method, path, body, address) {
	const isApi = path.startsWith('/api')
	const useDirect = direct && isApi
	const payload = body === undefined ? undefined : JSON.stringify(body)
	const start = performance.now()
	return new Promise(resolve => {
		let settled = false
		const done = (status, text) => {
			// Giving up on a request makes its socket report an error as well.
			if (settled) return
			settled = true
			clearTimeout(timer)
			samples.push({ step, status, ms: performance.now() - start, at: Date.now() - startedAt })
			let json
			try {
				json = text && JSON.parse(text)
			} catch {
				// An HTML page or an error text.
			}
			resolve({ status, json })
		}
		const req = http.request(
			{
				agent,
				method,
				host: useDirect ? directHosts[nextHost++ % directHosts.length] : base.hostname,
				port: useDirect ? direct.port || 80 : base.port || 80,
				path: useDirect ? path.slice('/api'.length) : path,
				headers: {
					...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
					...(useDirect ? { 'x-forwarded-for': address } : {}),
					'accept-encoding': 'identity'
				}
			},
			response => {
				const chunks = []
				response.on('data', chunk => chunks.push(chunk))
				response.on('end', () => done(response.statusCode, Buffer.concat(chunks).toString('utf8')))
				response.on('error', () => done('broken', ''))
			}
		)
		const timer = setTimeout(() => {
			done('timeout', '')
			req.destroy()
		}, CLIENT_TIMEOUT_MS)
		req.on('error', error => done(error.code ?? 'error', ''))
		req.end(payload)
	})
}

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday']

function toUnit(course, unit, slot) {
	return {
		courseId: course.id,
		courseIdent: course.ident,
		courseTitle: course.title ?? '',
		courseTitleCs: course.title_cs ?? '',
		courseTitleEn: course.title_en ?? '',
		unitId: unit.id,
		unitType: 'lecture',
		slotId: slot.id,
		day: slot.day ?? undefined,
		timeFrom: slot.time_from ?? 0,
		timeTo: slot.time_to ?? 0,
		location: slot.location ?? undefined
	}
}

async function student(number) {
	const address = `10.${(number >> 16) & 255}.${(number >> 8) & 255}.${number & 255}`
	const call = (step, method, path, body) => request(step, method, path, body, address)

	await call('page', 'GET', '/')
	const first = await call('wizard', 'POST', '/api/study_plans', { semesters: ['ZS'], limit: 0, offset: 0 })
	const faculty = pick(first.json?.facets?.faculties ?? [])?.value
	if (!faculty) return
	await pause()
	const second = await call('wizard', 'POST', '/api/study_plans', { faculty_ids: [faculty], semesters: ['ZS'], limit: 0, offset: 0 })
	const year = Number(pick(second.json?.facets?.years ?? [])?.value)
	if (!year) return
	await pause()
	const third = await call('wizard', 'POST', '/api/study_plans', { faculty_ids: [faculty], years: [year], semesters: ['ZS'], limit: 100, offset: 0 })
	const plan = pick(third.json?.data ?? [])
	if (!plan) return
	await pause()
	await call('plan courses', 'POST', '/api/study_plans/courses', { study_plan_ids: [plan.id] })
	await pause()

	const filters = { study_plan_ids: [plan.id], limit: 50, offset: 0, detail: 'list' }
	const list = await call('course list', 'POST', '/api/courses', filters)
	let courses = list.json?.data ?? []

	const excluded = []
	const basket = []
	for (let action = 0; action < 6; action++) {
		await pause()
		const course = pick(courses)
		const unit = course && pick(course.units ?? [])
		const slot = unit?.slots?.find(entry => entry.day && entry.time_from != null)
		if (slot) {
			basket.push(toUnit(course, unit, slot))
			excluded.push({ day: slot.day, time_from: slot.time_from, time_to: slot.time_to })
		}
		const from = 450 + 15 * random(40)
		const change = pick([
			{ exclude_times: excluded.length ? excluded : undefined },
			{ include_times: [{ day: pick(DAYS), time_from: from, time_to: from + 180 }] },
			{ languages: [pick(['czech', 'english'])] },
			{ title: pick(['statystyka', 'marketyng', 'ekonomija']) },
			{ search: pick(['ekonomie', 'matematika', 'účet', 'management', 'data', 'právo', '4IT']) },
			{ study_plan_ids: undefined, faculty_ids: [faculty], semesters: ['LS'], offset: 50 * random(6) }
		])
		const next = await call('filter change', 'POST', '/api/courses', { ...filters, ...change })
		if (next.json?.data?.length) courses = next.json.data
		// The page explains an empty list with one light request for each filter that could be taken away.
		else if (next.status === 200) {
			const count = body => call('why empty', 'POST', '/api/courses', { ...body, limit: 1, offset: 0, facets: false })
			await count({ study_plan_ids: [plan.id] })
			await count({ study_plan_ids: [plan.id], semesters: ['ZS'] })
			await Promise.all(Object.keys(change).map(key => count({ ...filters, ...change, [key]: undefined })))
		}
	}

	if (Math.random() < 0.25) {
		const ids = [...new Set((list.json?.data ?? []).filter(course => course.units?.length).map(course => course.id))].slice(0, 8)
		await call('optimizer', 'POST', '/api/optimize', { course_ids: ids, constraints: {}, mode: 'build' })
	}
	if (basket.length && Math.random() < 0.3) {
		const created = await call('share', 'POST', '/api/share', { units: basket })
		if (created.json?.id) await call('share', 'GET', `/api/share/${created.json.id}`)
	}
	if (basket.length && Math.random() < 0.2) {
		await call('calendar', 'POST', '/api/ical', {
			units: basket,
			configs: basket.map(unit => ({ slotId: unit.slotId, title: unit.courseTitle, location: '', description: '' })),
			semesterStart: '2027-02-08',
			semesterEnd: '2027-05-16'
		})
	}
}

const quantile = (sorted, q) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0)

function summarize(entries) {
	const sorted = entries.map(entry => entry.ms).sort((a, b) => a - b)
	const failed = entries.filter(entry => !(entry.status >= 200 && entry.status < 300))
	const reasons = {}
	for (const entry of failed) reasons[entry.status] = (reasons[entry.status] ?? 0) + 1
	return {
		requests: entries.length,
		failed: failed.length,
		p50: quantile(sorted, 0.5),
		p95: quantile(sorted, 0.95),
		p99: quantile(sorted, 0.99),
		max: quantile(sorted, 1),
		reasons
	}
}

const students = []
const total = Math.round(RATE * SECONDS)
const seed = random(1 << 20)
await new Promise(resolve => {
	let started = 0
	const timer = setInterval(() => {
		const due = Math.min(total, Math.floor(((Date.now() - startedAt) / 1000) * RATE) + 1)
		while (started < due) students.push(student(seed + started++).catch(error => console.error(error)))
		if (started >= total) {
			clearInterval(timer)
			resolve()
		}
	}, 50)
})
await Promise.all(students)
agent.destroy()

const steps = [...new Set(samples.map(sample => sample.step))]
const summary = {
	rate: RATE,
	seconds: SECONDS,
	students: total,
	requestsPerSecond: Math.round(samples.length / ((Date.now() - startedAt) / 1000)),
	all: summarize(samples),
	steps: Object.fromEntries(steps.map(step => [step, summarize(samples.filter(sample => sample.step === step))]))
}
console.log(`${total} students at ${RATE}/s, ${summary.requestsPerSecond} requests/s on average`)
console.table(
	Object.fromEntries(
		Object.entries({ ...summary.steps, all: summary.all }).map(([step, { reasons, ...numbers }]) => [
			step,
			{
				...numbers,
				reasons: Object.entries(reasons)
					.map(([reason, count]) => `${reason}: ${count}`)
					.join(', ')
			}
		])
	)
)
if (args.json) fs.writeFileSync(args.json, JSON.stringify(summary, null, 2))
