/**
 * How often one page is asked for when InSIS cannot answer it: every job attempt sends the request at most
 * `httpTries` times, so 2 x 3 = 6 requests in the worst case. The two multiply, so change them only together.
 */
export const InSISRequestTries = { httpTries: 2, jobAttempts: 3 } as const

/** Options of every job on the request queue, whichever service adds it. */
export const ScraperRequestJobOptions = {
	attempts: InSISRequestTries.jobAttempts,
	backoff: { type: 'exponential', delay: 10_000 },
	removeOnFail: { age: 86_400, count: 5000 }
} as const

/**
 * Options of scrape results on the response queue. The page is already fetched, so a result must outlast a database
 * that is away for some minutes: 5 s, 10 s, 20 s ... add up to more than ten minutes.
 */
export const ScraperResponseJobOptions = {
	attempts: 8,
	backoff: { type: 'exponential', delay: 5000 },
	removeOnFail: { age: 86_400, count: 5000 }
} as const

/** BullMQ takes jobs without a priority first, so a visitor's refresh does not wait behind thousands of pages. */
export const BulkScrapePriority = 10
