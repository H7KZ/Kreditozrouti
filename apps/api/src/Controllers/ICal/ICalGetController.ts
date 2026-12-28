import type { ICalCreateRequest } from '@kreditozrouti/types'
import { generateIcal } from '@kreditozrouti/core/domain'
import { Request, Response } from 'express'
import { Errors } from '@api/Errors'
import { StoredTimetables } from '@api/Services/StoredTimetables'

export default async function ICalGetController(req: Request<{ id: string }>, res: Response) {
	const calendar = (await StoredTimetables.open('ical', req.params.id)) as ICalCreateRequest | null
	if (!calendar) throw Errors.notFound('iCal link not found or expired')

	const { units, configs, ...options } = calendar

	const ics = generateIcal(units, configs, options)

	res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
	res.setHeader('Content-Disposition', 'attachment; filename="kreditozrouti.ics"')
	return res.status(200).send(ics)
}
