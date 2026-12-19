import { Request, Response } from 'express'
import * as z from 'zod'
import { Errors } from '@api/Errors'
import { logger } from '@api/logger'
import { onceCourseUpdated } from '@api/Services/CourseUpdatesService'
import ScraperService from '@api/Services/ScraperService'
import { closeSSE, initSSE, sendSSEEvent, startSSEHeartbeat } from '@api/Utils/Sse'

const SSE_TIMEOUT_MS = 5 * 60 * 1000 // 5 minutes

const ParamsSchema = z.object({ id: z.coerce.number().int().positive() })

function parseCourseId(req: Request): number {
	const result = ParamsSchema.safeParse(req.params)
	if (!result.success) throw Errors.validation(result.error.issues)
	return result.data.id
}

export const CourseScraperController = {
	async trigger(req: Request, res: Response): Promise<void> {
		const jobId = await ScraperService.enqueueCourseScrapeById(parseCourseId(req))
		res.status(202).json({ jobId })
	},

	/** Streams `progress`, then one `complete` or `error`, and closes. */
	async status(req: Request, res: Response): Promise<void> {
		const courseId = parseCourseId(req)

		initSSE(res)

		let stopListening: (() => void) | undefined
		let finished = false
		const heartbeat = startSSEHeartbeat(res)
		const timeout = setTimeout(() => finish('error', { type: 'TIMEOUT', message: 'Scrape did not complete within the allowed time.' }), SSE_TIMEOUT_MS)

		function cleanup() {
			finished = true
			clearInterval(heartbeat)
			clearTimeout(timeout)
			stopListening?.()
		}

		function finish(event: 'complete' | 'error', data: unknown) {
			if (finished) return
			sendSSEEvent(res, event, data)
			cleanup()
			closeSSE(res)
		}

		req.on('close', cleanup)

		try {
			stopListening = await onceCourseUpdated(courseId, update => {
				if (update.status === 'failed') finish('error', { type: 'SCRAPE_FAILED', message: 'InSIS could not be read.' })
				else finish('complete', update)
			})
		} catch (error) {
			logger.error({ err: error, course_id: courseId }, 'scrape_status.subscribe_failed')
			finish('error', { type: 'INTERNAL', message: 'The refresh cannot be followed.' })
			return
		}

		// The visitor may have left, or the refresh finished, while Redis was answering.
		if (finished) stopListening()
		else sendSSEEvent(res, 'progress', { status: 'waiting' })
	}
}
