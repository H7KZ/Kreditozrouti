/**
 * What happens to a limited request while Redis cannot count it.
 *
 * - `count-here`: this process counts for itself, so the request goes on and a flood is still bounded, by the limit times the replicas.
 * - `refuse`: the request could not be served anyway, because it stores something in Redis. It gets a 503, not a 429: the visitor did
 *   nothing too often.
 */
type WithoutRedis = 'count-here' | 'refuse'

export interface LimitPolicy {
	points: number
	/** Window in seconds. */
	duration: number
	withoutRedis: WithoutRedis
	message: string
	/** Extra code some clients match on. */
	code?: string
}

/**
 * Every limit on what visitors may ask of the site's own routes, per visitor unless the name says otherwise. The partner API counts
 * per customer and lets everybody through without Redis, see `PartnerAuthMiddleware`.
 */
export const LIMITS = {
	share: { points: 10, duration: 60, withoutRedis: 'refuse', code: '429000', message: 'Too many share requests. Please wait.' },
	ical: { points: 10, duration: 60, withoutRedis: 'refuse', code: '429000', message: 'Too many iCal requests. Please wait.' },

	/** Opening shared timetables and calendars. The students at the university share an address. */
	storedRead: { points: 300, duration: 60, withoutRedis: 'refuse', message: 'Too many links were opened. Please wait.' },
	/**
	 * Kilobytes. Timetables and calendars stay for 180 days in the Redis that also holds the queues. A usual one takes about 6,
	 * and the students at the university share an address.
	 */
	storedPerDay: { points: 20_000, duration: 86_400, withoutRedis: 'refuse', code: '429000', message: 'Too many timetables were stored today.' },

	optimize: { points: 50, duration: 600, withoutRedis: 'count-here', message: 'Too many optimize requests. Please wait before trying again.' },

	/** Protects Studolog. Its shared quota lives in Redis and refuses by itself when that is away. */
	studolog: { points: 30, duration: 60, withoutRedis: 'count-here', message: 'Too many rating requests. Please wait.' },

	/** An open stream costs a connection for up to five minutes. Triggers are limited more tightly, so a visitor never gets here. */
	scrapeStatus: { points: 30, duration: 600, withoutRedis: 'count-here', message: 'Too many status requests. Please wait.' },

	/** A refresh is a job in Redis and a request to InSIS, so nothing uncounted may pass. */
	scrape: { points: 3, duration: 600, withoutRedis: 'refuse', message: 'Too many scrape requests. Please wait before trying again.' },
	scrapePerCourse: { points: 1, duration: 600, withoutRedis: 'refuse', message: 'This course was refreshed a few minutes ago.' },
	/**
	 * What all visitors together may cost InSIS. A refresh reads two pages: 150 are 300 requests in ten minutes, an eighth of what the
	 * InSIS limit lets through, so scheduled scrapes go on. 3,000 a day are 6,000 requests, about one and a half catalog scrapes. The
	 * arithmetic is in docs/adr/0009-insis-breaker-and-refresh-budget.md.
	 */
	scrapeByAll: { points: 150, duration: 600, withoutRedis: 'refuse', message: 'Too many courses are being refreshed. Please wait before trying again.' },
	scrapeByAllPerDay: { points: 3000, duration: 86_400, withoutRedis: 'refuse', message: 'Too many courses were refreshed today.' },

	/**
	 * Students on the university network share addresses, so the window is short; the daily total bounds what a flood from many
	 * addresses can post to the channel. An outage is when reports matter most, so they go on without Redis.
	 */
	bugReport: { points: 5, duration: 600, withoutRedis: 'count-here', code: 'rate-limited', message: 'Too many bug reports. Please wait.' },
	bugReportsPerDay: { points: 100, duration: 86_400, withoutRedis: 'count-here', message: 'Too many bug reports today.' }
} satisfies Record<string, LimitPolicy>

export type LimitName = keyof typeof LIMITS
