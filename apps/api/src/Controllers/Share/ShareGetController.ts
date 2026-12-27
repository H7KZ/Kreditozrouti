import type { ShareableUnit, ShareGetResponse } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import { redis } from '@api/clients'
import { Errors } from '@api/Errors'

const SHARE_TTL_SECONDS = 180 * 24 * 60 * 60 // 180 days

export default async function ShareGetController(req: Request, res: Response<ShareGetResponse>) {
	const { id } = req.params
	const raw = await redis.get(`share:${id}`)

	if (!raw) throw Errors.notFound('Share link not found or expired')

	// Rolling TTL: reset expiry on each visit
	await redis.expire(`share:${id}`, SHARE_TTL_SECONDS)

	const share = JSON.parse(raw) as ShareGetResponse | ShareableUnit[]
	// Links made before the date was recorded hold only the units.
	return res.status(200).json(Array.isArray(share) ? { units: share } : share)
}
