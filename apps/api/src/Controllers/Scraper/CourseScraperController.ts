import { Request, Response } from 'express'
import { logger } from '@api/logger'
import { CourseRefreshService } from '@api/Services/CourseRefreshService'
import { onceCourseUpdated } from '@api/Services/CourseUpdatesService'
import { flushAnswersBefore } from '@api/Services/ResponseCacheService'
import { parseCourseId } from '@api/Utils/courseId'
import { closeSSE, initSSE, sendSSEEvent, startSSEHeartbeat } from '@api/Utils/Sse'

const SSE_TIMEOUT_MS = 5 * 60 * 1000 // 5 minutes

/** The web app opens the stream just before it asks for the refresh, and expects the answer to that one first. */
const STORED_ANSWER_DELAY_MS = 1000

export const CourseScraperController = {
	async trigger(req: Request, res: Response): Promise<void> {
		const jobId = await CourseRefreshService.request(parseCourseId(req))
		res.status(202).json({ jobId })
	},

	/** Streams `progress`, then one `complete` or `error`, and closes. A course scraped a few minutes ago completes at once. */
	async status(req: Request, res: Response): Promise<void> {
		const courseId = parseCourseId(req)

		initSSE(res)

		let stopListening: (() => void) | undefined
		let finished = false
		let storedAnswer: NodeJS.Timeout | undefined
		const heartbeat = startSSEHeartbeat(res)
		const timeout = setTimeout(() => finish('error', { type: 'TIMEOUT', message: 'Scrape did not complete within the allowed time.' }), SSE_TIMEOUT_MS)

		function cleanup() {
			finished = true
			clearInterval(heartbeat)
			clearTimeout(timeout)
			clearTimeout(storedAnswer)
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
		if (finished) {
			stopListening()
			return
		}
		sendSSEEvent(res, 'progress', { status: 'waiting' })

		// Looked up after the subscription, so a refresh that ends right now is seen by one of the two.
		const fresh = await CourseRefreshService.freshRow(courseId).catch(() => null)
		if (!fresh) return
		try {
			// The page asks for the course as soon as it hears "complete", and must not get the answer from before the scrape.
			await flushAnswersBefore(fresh.writtenAt)
		} catch (error) {
			logger.error({ err: error, course_id: courseId }, 'scrape_status.cache_flush_failed')
			finish('error', { type: 'INTERNAL', message: 'The refreshed course cannot be shown yet.' })
			return
		}
		if (!finished)
			storedAnswer = setTimeout(() => finish('complete', { status: 'done', courseId, updatedAt: fresh.scrapedAt.toISOString() }), STORED_ANSWER_DELAY_MS)
	}
}
