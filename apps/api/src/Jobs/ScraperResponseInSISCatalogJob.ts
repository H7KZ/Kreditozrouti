import type { ScraperInSISCatalogResponseJob, ScraperInSISPeriodListing } from '@kreditozrouti/types'
import { mysql } from '@api/clients'
import LoggerJobContext from '@api/Context/LoggerJobContext'
import { CourseTable } from '@api/Database/types'
import { recordCatalogListing } from '@api/metrics'
import ScrapePeriodService from '@api/Services/ScrapePeriodService'
import ScraperService from '@api/Services/ScraperService'

/**
 * The largest part of the stored courses of a period that may be missing from a listing. Many courses of one faculty can
 * leave the catalog at once, about 8 % of a semester; when more are missing, the listing is taken as not whole.
 */
const MAX_UNLISTED_SHARE = 0.1

/**
 * Asks InSIS for the stored courses that a complete catalog listing does not name. Nothing is deleted here: only the
 * course page itself decides that a course is gone, see `handleNotFound` in the course job.
 */
export default async function ScraperResponseInSISCatalogJob({ catalog }: ScraperInSISCatalogResponseJob): Promise<void> {
	if (!catalog.complete_periods?.length) return

	const expected = await ScrapePeriodService.getExpectedPeriods()
	for (const listing of catalog.complete_periods) {
		// An operator can list any period, but nobody plans an old one, so its courses are not worth a request.
		if (expected.some(({ semester, year }) => semester === listing.semester && year === listing.year)) await compareListing(listing)
	}
}

async function compareListing({ semester, year, course_ids }: ScraperInSISPeriodListing): Promise<void> {
	const stored = await mysql.selectFrom(CourseTable._table).select(['id', 'url']).where('semester', '=', semester).where('year', '=', year).execute()
	const listed = new Set(course_ids)
	const unlisted = stored.filter(({ id }) => !listed.has(id))
	const isWhole = unlisted.length <= stored.length * MAX_UNLISTED_SHARE

	recordCatalogListing(isWhole ? 'compared' : 'refused')
	LoggerJobContext.add({
		[`listing_${semester}_${year}`]: { outcome: isWhole ? 'compared' : 'refused', stored: stored.length, listed: listed.size, unlisted: unlisted.length }
	})
	if (isWhole) await ScraperService.enqueueUnlistedCourses(unlisted)
}
