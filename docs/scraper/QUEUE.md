# Scraper queues

The API produces on `ScraperRequestQueue` and consumes `ScraperResponseQueue`; the scraper does the reverse. Names are defined in [`packages/core/src/queue/names.ts`](../../packages/core/src/queue/names.ts). Payloads are discriminated unions in [`packages/types/src/queue.ts`](../../packages/types/src/queue.ts).

## Workers and retries

| Worker                 |   Concurrency | Stall recoveries |
| ---------------------- | ------------: | ---------------: |
| Scraper request worker | 1 per process |                3 |
| API response worker    | 2 per process |                2 |

Scraper request jobs use three attempts with exponential backoff starting at 10 seconds, whether the API or the scraper queued them. One attempt sends a request at most twice, so a page InSIS cannot answer is asked for six times at most; both numbers are in [`packages/core/src/queue/retry.ts`](../../packages/core/src/queue/retry.ts). Response jobs use eight attempts with backoff starting at 5 seconds, about ten minutes, because their page is already fetched and only the database has to come back. Failed jobs are retained for 24 hours, at most 5000 of them. A returned `null` counts as completed; thrown errors trigger retry or failure. A job that may not ask InSIS now is delayed and keeps its attempts.

A page queued by a discovery job is not queued again until that job is done or has failed for good, however long it waits. The same holds for a visitor's refresh of one course, scheduled discovery runs and the gap sweep. Manual API discovery commands only drop a repeat within 30 seconds.

Requests queued in bulk by a discovery job or by `retry-failed` get a BullMQ priority; BullMQ takes jobs without one first, so a visitor's course refresh does not wait behind a full scrape. Bulk jobs are therefore counted in the `prioritized` state, not `waiting`.

When a course request fails for good, the scraper publishes `failed` on `course:updated:<id>`, and the API does the same when a result could not be stored. The status stream in the API then tells the waiting visitor.

## InSIS rate limit

The BullMQ worker's concurrency is not the outbound request limit: discovery jobs fan out within a single job. The Axios request interceptor reserves a slot in one Redis token bucket for every InSIS request, including retries and the test request below. Redirects are not followed, because a followed one would spend no slot. Defaults are `INSIS_RATE_LIMIT_RPS=4`, `INSIS_RATE_LIMIT_BURST=8`, and `INSIS_RATE_LIMIT_MAX_WAIT_MS=30000`. If Redis cannot be consulted, or no slot comes free in time, nothing is sent and the job is delayed for a minute. See [ADR 0002](../adr/0002-global-insis-rate-limit-not-a-concurrency-knob.md).

The client refuses any URL outside `https://insis.vse.cz` and gives up on a request after 30 seconds, counted to the last byte, because one endless answer would stop a worker that runs one job at a time.

### Pauses

`InSISBreakerService` keeps one state for all replicas in Redis. While `scraper:insis:paused` exists, every replica delays its jobs instead of asking.

- 429, or 503 with `Retry-After`: InSIS is left alone for as long as it asks, at most 7 days; without a time, for a minute and then longer. When the test after a break gets the same answer, the longer of the named time and our own next pause counts, so a fault of two hours can keep us away for up to four more.
- 403: a pause of one minute, whatever happened before. When the test after it is good, a 403 counts like the pages below for an hour.
- Five different pages in a row that are not what we asked for (error, redirect, timeout, login or maintenance page, missing required fields): one request for the catalog, at most once a minute. Scraping pauses only when that fails too.

Course pages can be closed while the catalog works. When 50 different courses queued in bulk are unusable in a row, courses in bulk are held back for a minute, then one of them goes out as a test; each unusable one makes the next pause four times longer, at most six hours. One good course page, whoever asked for it, ends this at once; held courses look again at least every hour. Only the first try of a bulk course counts, because the repeats of the broken pages follow each other at the end of a scrape. Refreshes that visitors ask for go on and never count. The keys are `scraper:insis:courses_*` and `scraper:insis:unusable_courses`.

After every other pause one single request asks for the catalog again. When it is good, scraping goes on by itself; otherwise the next pause is four times longer, at most six hours. One broken or restricted course page therefore never stops the others for more than a minute an hour. Every request passes a reader (`PageReader`) that throws when the page is not the expected one; that is how the breaker hears about login pages answered with 200. The reasons are in [ADR 0009](../adr/0009-insis-breaker-and-refresh-budget.md).

`scraper_insis_breaker_open` is 1 from the start of a pause until a good answer, `scraper_insis_pause_remaining_seconds` counts down, and `scraper_insis_pauses_total` counts pauses by `reason` (`refused`, `unusable`, `limited`, `courses`). The first two are read from Redis and equal on every replica, so rules take `max`. Delete `scraper:insis:paused` (or `scraper:insis:courses_paused`) to end a pause by hand, but only when the school agrees ([InSIS refuses us](../runbooks/insis-refuses-us.md)).

The API registers production schedules for course and plan discovery near a registration, academic events, faculty visibility, and missing-course sweeps. See [API jobs](../api/JOBS.md#production-schedules). Development runs use [operator commands](../api/ENDPOINTS.md#operator-routes).

Queue depth and worker outcomes are exposed through the API and scraper metrics endpoints. Restart the API after clearing Redis so it can register schedules again.
