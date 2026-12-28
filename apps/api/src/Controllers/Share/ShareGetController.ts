import type { ShareableUnit, ShareGetResponse } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import { Errors } from '@api/Errors'
import { StoredTimetables } from '@api/Services/StoredTimetables'

export default async function ShareGetController(req: Request<{ id: string }>, res: Response<ShareGetResponse>) {
	const share = (await StoredTimetables.open('share', req.params.id)) as ShareGetResponse | ShareableUnit[] | null
	if (!share) throw Errors.notFound('Share link not found or expired')

	// Links made before the date was recorded hold only the units.
	return res.status(200).json(Array.isArray(share) ? { units: share } : share)
}
