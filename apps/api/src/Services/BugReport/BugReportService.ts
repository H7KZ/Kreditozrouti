import type { BugReportRequest, BugReportResponse } from '@kreditozrouti/types'
import { RateLimiterRedis } from 'rate-limiter-flexible'
import { redis } from '@api/clients'
import Config from '@api/Config/Config'
import { logger } from '@api/logger'
import { buildBugReportPayload } from '@api/Services/BugReport/BugReportPayload'

const DISCORD_TIMEOUT_MS = 5000

/** Bounds what a flood from many addresses can post to the channel. */
const DAILY_BUDGET = 100
const dailyBudget = new RateLimiterRedis({ storeClient: redis, keyPrefix: 'bug-report:day', points: DAILY_BUDGET, duration: 24 * 60 * 60 })

const BugReportService = {
	/** Posts a report to Discord. Never throws: the visitor gets an answer whatever Discord or Redis does. */
	async submit(report: BugReportRequest): Promise<BugReportResponse> {
		if (!Config.bugReport.webhookUrl) return { ok: false, code: 'disabled' }

		try {
			await dailyBudget.consume('all')
		} catch {
			logger.warn('bug_report.daily_budget_exhausted')
			return { ok: false, code: 'daily-budget' }
		}

		const payload = buildBugReportPayload({ ...report, version: Config.build.version })
		try {
			const response = await fetch(Config.bugReport.webhookUrl, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS)
			})
			if (response.ok) return { ok: true }
			logger.warn({ status: response.status }, 'bug_report.post_failed')
		} catch (error) {
			// Only the name: a fetch error can carry the webhook URL, which is a secret.
			logger.warn({ reason: error instanceof Error ? error.name : 'unknown' }, 'bug_report.post_failed')
		}
		return { ok: false, code: 'delivery-failed' }
	}
}

export default BugReportService
