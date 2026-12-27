import type { AddressInfo } from 'node:net'
import express from 'express'
import { expect, it } from 'vitest'
import { ParserJSONMiddleware } from '@api/Middlewares/ParserMiddleware'
import { MAX_TIMETABLE_MEETINGS } from '@api/Validations'

it('takes a timetable with as many meetings as the validation allows', async () => {
	const app = express()
	app.post('/', ParserJSONMiddleware, (req, res) => void res.json((req.body as unknown[]).length))
	const server = app.listen(0)
	const meeting = {
		courseIdent: '4IT101',
		courseTitle: 'x'.repeat(120),
		courseTitleCs: 'x'.repeat(120),
		courseTitleEn: 'x'.repeat(120),
		lecturer: 'x'.repeat(200)
	}

	const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(Array.from({ length: MAX_TIMETABLE_MEETINGS }, () => meeting))
	})
	server.close()

	expect(await response.json()).toBe(MAX_TIMETABLE_MEETINGS)
})
