import type { BugReportErrorCode, BugReportResponse } from '@kreditozrouti/types'
import { BUG_REPORT_MAX_LENGTH } from '@kreditozrouti/types'
import { Request, Response } from 'express'
import * as z from 'zod'
import BugReportService from '@api/Services/BugReport/BugReportService'

const BugReportSchema = z.object({
	message: z.string().trim().min(1).max(BUG_REPORT_MAX_LENGTH),
	path: z.string().startsWith('/').max(300)
})

/** A Discord outage is 424, not 5xx: it is not our availability problem and must not raise those alerts. */
const STATUS: Record<BugReportErrorCode, number> = {
	invalid: 422,
	'rate-limited': 429,
	'daily-budget': 429,
	disabled: 404,
	'delivery-failed': 424
}

export const BugReportController = {
	async submit(req: Request, res: Response<BugReportResponse>) {
		const body = BugReportSchema.safeParse(req.body)
		const result: BugReportResponse = body.success ? await BugReportService.submit(body.data) : { ok: false, code: 'invalid' }

		res.status(result.ok ? 202 : STATUS[result.code]).json(result)
	}
}
