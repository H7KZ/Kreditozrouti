import type { BugReportErrorCode, BugReportRequest, BugReportResponse } from '@kreditozrouti/types'
import { quietApi } from '@web/api'

/** A connection that failed before the API answered; the API never sends this code. */
export type BugReportFailure = BugReportErrorCode | 'offline'

/** Sends a bug report. Returns why it failed, or null when it was delivered. */
export async function sendBugReport(report: BugReportRequest): Promise<BugReportFailure | null> {
	try {
		const { data } = await quietApi.post<BugReportResponse | { code?: BugReportErrorCode }>('/bug-report', report, { validateStatus: () => true })
		if ('ok' in data && data.ok) return null
		return data.code ?? 'delivery-failed'
	} catch {
		return 'offline'
	}
}
