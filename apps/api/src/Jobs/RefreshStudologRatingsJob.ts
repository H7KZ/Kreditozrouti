import { getPeriodsForLastYears } from '@kreditozrouti/core/domain'
import Config from '@api/Config/Config'
import { ApiError } from '@api/Errors'
import { logger } from '@api/logger'
import { StudologRatingStore } from '@api/Services/StudologRatingStore'
import StudologService from '@api/Services/StudologService'

/** Runs every minute, so this is also the number of lookups per minute. The rest of Studolog's quota stays for visitors. */
const RATINGS_PER_RUN = 10

/**
 * Looks up a few ratings that are missing or old, for the semesters the course list offers. All courses take some hours,
 * spread out so that Studolog never sees a burst. Stops at the first refusal; the next run goes on from there.
 */
export default async function RefreshStudologRatingsJob(): Promise<void> {
	await StudologRatingStore.deleteExpired()
	if (!Config.studolog.apiKey) return

	const idents = await StudologRatingStore.findDue(getPeriodsForLastYears(1), RATINGS_PER_RUN)
	let refreshed = 0
	for (const ident of idents) {
		try {
			await StudologService.refresh(ident)
			refreshed++
		} catch (error) {
			if (!(error instanceof ApiError)) throw error
			break
		}
	}

	if (idents.length > 0) logger.info({ due: idents.length, refreshed }, 'studolog.ratings_refreshed')
}
