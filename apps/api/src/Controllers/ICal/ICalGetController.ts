import type { ICalCreateRequest } from '@kreditozrouti/types'
import { generateIcal } from '@kreditozrouti/core/domain'
import { Request, Response } from 'express'
import { redis } from '@api/clients'
import { Errors } from '@api/Errors'

const ICAL_TTL_SECONDS = 180 * 24 * 60 * 60 // 180 days

export default async function ICalGetController(req: Request, res: Response) {
	const { id } = req.params
	const raw = await redis.get(`ical:${id}`)

	if (!raw) throw Errors.notFound('iCal link not found or expired')

	await redis.expire(`ical:${id}`, ICAL_TTL_SECONDS)

	const { units, configs, ...options } = JSON.parse(raw) as ICalCreateRequest

	const ics = generateIcal(units, configs, options)

	res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
	res.setHeader('Content-Disposition', 'attachment; filename="kreditozrouti.ics"')
	return res.status(200).send(ics)
}
