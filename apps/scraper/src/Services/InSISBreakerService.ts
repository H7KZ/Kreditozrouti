import { redis } from '@scraper/clients'
import { logger } from '@scraper/logger'
import { recordInSISPause } from '@scraper/metrics'

/**
 * Decides when InSIS is left alone. All state is in Redis, so what one replica learns holds for all of them.
 *
 * - closed: requests go out.
 * - paused: nobody asks.
 * - testing: the pause is over and one single request goes out, always for the catalog, a page that is known to be good.
 *   It closes the breaker or starts the next, longer pause.
 *
 * A visitor can ask for any course at any time, and some course pages are broken or closed for good. So no answer about a
 * course page starts more than the shortest pause: several unusable pages only ask for a test of the catalog, a refusal
 * pauses for a minute and is then tested the same way. Only a failed test, or InSIS asking for it, makes a pause long.
 *
 * Course pages can be closed while the catalog works. A second, smaller pause covers that: it holds back only the courses
 * queued in bulk and is moved only by them, so what visitors ask for can end it but never start it.
 */
/** Its expiry is the end of the pause. Deleting it by hand ends the pause early. */
const PAUSE_KEY = 'scraper:insis:paused'

/** Exists from the start of a pause until the test passed. Holds the reason of the first pause since then. */
const TESTING_KEY = 'scraper:insis:testing'

/** Held by the one request that tests the catalog. Its expiry covers a worker that died with it. */
const TEST_KEY = 'scraper:insis:test'

/** Exists for a while after a good test. */
const TRUSTED_KEY = 'scraper:insis:trusted'

/** How many pauses followed each other; each one is longer than the last. */
const LEVEL_KEY = 'scraper:insis:pause_level'

/** Set of the pages that were unusable since the last usable one. */
const UNUSABLE_KEY = 'scraper:insis:unusable_pages'

/** Exists for a while after a refusal turned out to be about one page. */
const REFUSAL_TESTED_KEY = 'scraper:insis:refusal_tested'

/** Its expiry is the end of a pause for courses in bulk. */
const COURSES_PAUSE_KEY = 'scraper:insis:courses_paused'

/** How many such pauses followed each other. Exists from the first one until a course page was good. */
const COURSES_LEVEL_KEY = 'scraper:insis:courses_pause_level'

/** Held by the one bulk course that goes out after such a pause. */
const COURSES_TEST_KEY = 'scraper:insis:courses_test'

/** Set of the bulk courses that were unusable since the last good course page. */
const UNUSABLE_COURSES_KEY = 'scraper:insis:unusable_courses'

const FIRST_PAUSE_MS = 60_000
const PAUSE_GROWTH = 4
const LONGEST_PAUSE_MS = 6 * 3_600_000

/** InSIS may ask for more than we would choose. The cap only keeps a nonsensical header from stopping us for good. */
const LONGEST_REQUESTED_PAUSE_MS = 7 * 86_400_000

/** One or two broken pages say nothing about InSIS, and a scrape has thousands. */
const UNUSABLE_PAGES = 5
const UNUSABLE_MEMORY_MS = 3_600_000

/**
 * That many different courses in a row mean the course pages are closed, not that some are broken: with every second page
 * broken, a run of 50 comes up once in 10^15 courses.
 */
const UNUSABLE_COURSES = 50

/** Held courses look again at least this often, because a visitor's refresh may have shown that the pages are open. */
const LONGEST_COURSE_HOLD_MS = 3_600_000

/** A course page is asked for up to two times, each after a wait for a slot. */
const COURSES_TEST_MS = 180_000

/** Refused course pages cannot stop everything more often than this. */
const REFUSAL_TESTED_MS = 3_600_000

/**
 * A good test does not make InSIS forget how fast we were, so after it limited us the next pause still is the longer one.
 * All other pauses start from the shortest again.
 */
const LEVEL_MEMORY_MS = 12 * 3_600_000

/** Broken pages cannot make us test more often than this. It is also how long a fault that begins right now can go unnoticed. */
const TRUST_MS = 60_000

/** Longer than waiting for a slot and the request may take together. */
const TEST_MS = 90_000

/** The others look again soon, because a test usually takes a second. */
const RECHECK_MS = 5000

export type InSISPauseReason = 'refused' | 'unusable' | 'limited' | 'courses'

/** Storing the state must not turn a page that was fetched into a failed one. Without Redis no request goes out anyway. */
async function store<T>(change: () => Promise<T>, otherwise: T): Promise<T> {
	try {
		return await change()
	} catch (error) {
		logger.error({ err: error }, 'scraper.insis_breaker_not_stored')
		return otherwise
	}
}

async function expectTest(reason: InSISPauseReason, pauseMs: number): Promise<void> {
	const first = (await redis.get(TESTING_KEY)) ?? reason
	await redis.set(TESTING_KEY, first, 'PX', pauseMs + LONGEST_REQUESTED_PAUSE_MS)
	await redis.del(TEST_KEY, UNUSABLE_KEY)
}

function announce(reason: InSISPauseReason, pauseMs: number): void {
	recordInSISPause(reason)
	logger.warn({ reason, pause_seconds: Math.ceil(pauseMs / 1000) }, 'scraper.insis_paused')
}

/**
 * Begins a pause and returns its length, or null when one runs already: answers that were on their way when it began do
 * not make it longer. Without `isLonger` it is the shortest one, whatever came before; a failed test after it still makes the
 * next one longer. Every key is written together with its end, so a process that dies in between leaves nothing for ever.
 */
async function beginPause(pauseKey: string, levelKey: string, reason: InSISPauseReason, isLonger = true): Promise<number | null> {
	if ((await redis.set(pauseKey, reason, 'PX', FIRST_PAUSE_MS, 'NX')) === null) return null

	// Only the one who set the pause gets here, so nobody else counts meanwhile.
	const before = Number(await redis.get(levelKey))
	const level = isLonger ? before + 1 : Math.max(before, 1)
	const ms = isLonger ? Math.min(FIRST_PAUSE_MS * PAUSE_GROWTH ** (level - 1), LONGEST_PAUSE_MS) : FIRST_PAUSE_MS
	await redis.set(levelKey, String(level), 'PX', ms + LEVEL_MEMORY_MS)
	await redis.set(pauseKey, reason, 'PX', ms)
	return ms
}

/** Starts a pause of our own choice. */
async function pause(reason: InSISPauseReason, isLonger = true): Promise<void> {
	const ms = await beginPause(PAUSE_KEY, LEVEL_KEY, reason, isLonger)
	if (ms === null) return
	await expectTest(reason, ms)
	announce(reason, ms)
}

async function pauseBulkCourses(): Promise<void> {
	const ms = await beginPause(COURSES_PAUSE_KEY, COURSES_LEVEL_KEY, 'courses')
	if (ms === null) return
	await redis.del(COURSES_TEST_KEY, UNUSABLE_COURSES_KEY)
	announce('courses', ms)
}

async function countUnusable(page: string): Promise<boolean> {
	// While the breaker is not closed, only the test decides; this is a late answer.
	if (await redis.exists(TESTING_KEY)) return false
	await redis.sadd(UNUSABLE_KEY, page)
	await redis.pexpire(UNUSABLE_KEY, UNUSABLE_MEMORY_MS)
	if ((await redis.scard(UNUSABLE_KEY)) < UNUSABLE_PAGES || (await redis.exists(TRUSTED_KEY))) return false
	return (await redis.set(TEST_KEY, '1', 'PX', TEST_MS, 'NX')) !== null
}

async function secondsLeft(): Promise<number> {
	const pausedMs = await InSISBreakerService.pausedFor().catch(() => 0)
	return Math.ceil((pausedMs || FIRST_PAUSE_MS) / 1000)
}

export const InSISBreakerService = {
	/**
	 * InSIS refused the request (403). That is usually meant for us, so everything stops for a minute. When the test then
	 * passes, only that page is closed, and for a while further refusals count like any other unusable page.
	 *
	 * @returns whether the caller has to test InSIS now
	 */
	async refused(page: string): Promise<boolean> {
		return store(async () => {
			if (await redis.exists(REFUSAL_TESTED_KEY)) return countUnusable(page)
			// One closed page, which a visitor may have chosen, so what InSIS answered to others before does not count.
			await pause('refused', false)
			return false
		}, false)
	},

	/**
	 * InSIS asked for a break, usually with its length. A shorter break never cuts a longer one. When InSIS asks again at the
	 * test after a break, the length it named was too short, so ours counts too and grows. Returns the seconds until the next try.
	 */
	async limited(seconds: number | undefined): Promise<number> {
		await store(async () => {
			const named = seconds === undefined ? 0 : Math.min(Math.max(1, Math.ceil(seconds)) * 1000, LONGEST_REQUESTED_PAUSE_MS)
			const isOurs = named === 0 || (await redis.exists(TESTING_KEY)) > 0
			const ours = isOurs ? await beginPause(PAUSE_KEY, LEVEL_KEY, 'limited') : null

			if ((await redis.pttl(PAUSE_KEY)) < named) await redis.set(PAUSE_KEY, 'limited', 'PX', named)
			else if (ours === null) return
			const ms = Math.max(named, ours ?? 0)
			await expectTest('limited', ms)
			announce('limited', ms)
		}, undefined)
		return secondsLeft()
	},

	/**
	 * An answer that is not the page we asked for: an error, a redirect, a login or maintenance page, a changed layout.
	 *
	 * @returns whether the caller has to test InSIS now, because several different pages in a row were unusable
	 */
	async unusable(page: string): Promise<boolean> {
		return store(() => countUnusable(page), false)
	},

	async usable(): Promise<void> {
		await store(() => redis.del(UNUSABLE_KEY), 0)
	},

	/** A course page was good, whoever asked for it. */
	async courseUsable(): Promise<void> {
		await store(async () => {
			await redis.del(UNUSABLE_COURSES_KEY, COURSES_TEST_KEY)
			if ((await redis.del(COURSES_LEVEL_KEY, COURSES_PAUSE_KEY)) > 0) logger.info('scraper.insis_courses_resumed')
		}, undefined)
	},

	/**
	 * Only for courses queued in bulk: a visitor chooses the course, and must not be able to stop a scrape with it.
	 *
	 * @param isRepeat whether the job failed before. The repeats of the broken pages of a scrape follow each other at its
	 * end, so they say nothing about the other pages and do not begin a pause.
	 */
	async bulkCourseUnusable(courseId: string, isRepeat = false): Promise<void> {
		await store(async () => {
			if (!(await redis.exists(COURSES_LEVEL_KEY))) {
				if (isRepeat) return
				await redis.sadd(UNUSABLE_COURSES_KEY, courseId)
				await redis.pexpire(UNUSABLE_COURSES_KEY, UNUSABLE_MEMORY_MS)
				if ((await redis.scard(UNUSABLE_COURSES_KEY)) < UNUSABLE_COURSES) return
			}
			await pauseBulkCourses()
		}, undefined)
	},

	/** Milliseconds a course queued in bulk has to wait, 0 when it may go out. After a pause one goes first. */
	async holdBulkCourse(): Promise<number> {
		return store(async () => {
			const pausedMs = await redis.pttl(COURSES_PAUSE_KEY)
			if (pausedMs > 0) return Math.min(pausedMs, LONGEST_COURSE_HOLD_MS)
			if (!(await redis.exists(COURSES_LEVEL_KEY))) return 0
			return (await redis.set(COURSES_TEST_KEY, '1', 'PX', COURSES_TEST_MS, 'NX')) === null ? RECHECK_MS : 0
		}, 0)
	},

	async testPassed(): Promise<void> {
		await store(async () => {
			// A refusal of another request began a pause meanwhile, and gets its own test.
			if (await redis.exists(PAUSE_KEY)) return
			await redis.set(TRUSTED_KEY, '1', 'PX', TRUST_MS)
			const reason = await redis.get(TESTING_KEY)
			if (reason === 'refused') await redis.set(REFUSAL_TESTED_KEY, '1', 'PX', REFUSAL_TESTED_MS)
			if (reason !== 'limited') await redis.del(LEVEL_KEY)
			await redis.del(TESTING_KEY, TEST_KEY, UNUSABLE_KEY)
			if (reason !== null) logger.info('scraper.insis_resumed')
		}, undefined)
	},

	/** Returns the seconds until the next test. */
	async testFailed(reason: 'refused' | 'unusable'): Promise<number> {
		await store(() => pause(reason), undefined)
		return secondsLeft()
	},

	/** Milliseconds nobody may ask InSIS, 0 when requests may go out. */
	async pausedFor(): Promise<number> {
		return Math.max(0, await redis.pttl(PAUSE_KEY))
	},

	/**
	 * The last check before a request goes out: how long it has to stay back, and whether its caller has to test InSIS
	 * first, which is granted to one at a time.
	 */
	async admit(): Promise<{ waitMs: number; isTest: boolean }> {
		const pausedMs = await InSISBreakerService.pausedFor()
		if (pausedMs > 0) return { waitMs: pausedMs, isTest: false }
		if (!(await redis.exists(TESTING_KEY))) return { waitMs: 0, isTest: false }

		const isTest = (await redis.set(TEST_KEY, '1', 'PX', TEST_MS, 'NX')) !== null
		return { waitMs: isTest ? 0 : RECHECK_MS, isTest }
	},

	/** For the metrics endpoint. A pause for courses in bulk counts too: without them the stored courses get old. */
	async state(): Promise<{ open: boolean; pausedSeconds: number }> {
		const open = (await redis.exists(TESTING_KEY)) > 0 || (await redis.exists(COURSES_LEVEL_KEY)) > 0
		const pausedMs = Math.max(await InSISBreakerService.pausedFor(), await redis.pttl(COURSES_PAUSE_KEY))
		return { open, pausedSeconds: pausedMs / 1000 }
	}
}
