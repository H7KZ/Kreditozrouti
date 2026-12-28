# API - AGENTS.md

> Full reference: [docs/api/](../../docs/api/README.md)

---

## Directory Structure

```
apps/api/src/
├── index.ts / app.ts / bullmq.ts
├── metrics.ts      # prom-client: request histogram, bullmq_job_count, worker metrics, proxy-guarded /metrics
├── clients/        # mysql, redis (requests), queueRedis (BullMQ, jobs)
├── Config/         # Config.ts - env vars; limits.ts - every visitor limit and what it does without Redis
├── Controllers/    # BugReport, Courses, StudyPlans, Scraper, Commands, Optimize, Share, ICal, Admin, V1 (partner API)
├── Services/       # Course, study-plan, scraper, optimization, and calendar logic; Partner/ (key auth, Redis/MySQL adapters), V1/ (public catalogue)
├── Database/       # types.ts + migrations/
├── Jobs/           # Scraper response jobs, gap sweep, daily registration scrape check, Studolog ratings refresh
├── Handlers/       # ScraperResponseHandler, ErrorHandler, ProblemHandler (/v1 problem+json)
├── Routes/         # BugReport, Courses, StudyPlans, Share, Optimize, ICal, Commands, Admin, V1
├── Middlewares/    # CacheMiddleware, RateLimitMiddleware, CommandMiddleware, LoggerMiddleware, PartnerAuthMiddleware, RetryAfterMiddleware
├── Errors/         # ApiError + Errors factory, toPublicError
├── Scripts/        # partnerKeys.ts - operator CLI for partner consumers and API keys
├── Tests/          # offline tests; db/*.dbtest.ts run on a real MySQL and Redis (`pnpm test:db`)
└── Utils/          # Sse.ts, capacity.ts, listen.ts, shutdown.ts, visitorAddress.ts, courseId.ts, redaction.ts
```

## Path Aliases

| Alias                   | Resolves to                 |
| ----------------------- | --------------------------- |
| `@api/*`                | `./src/*`                   |
| `@scraper/*`            | `../scraper/src/*`          |
| `@kreditozrouti/core/*` | `../../packages/core/src/*` |

Shared DTO and queue types come from `@kreditozrouti/types`.

---

## Critical Invariants

**Controllers** use named function namespace objects, not classes:

```typescript
export const CoursesController = {
	async handleRequest(req: Request, res: Response) { ...
	}
}
```

**Zod schemas** are co-located with their controller or route. Check the owning handler before changing validation.

**Times** are stored as **minutes from midnight** (0-1439). `08:00` -> `480`.

**Pipe-delimited fields:** `languages` and `lecturers` on `insis_courses` are pipe-delimited strings, parsed in the
service layer.

**Cache invalidation:** `CacheMiddleware` uses SHA-256 of `METHOD:full-route-path:sorted-body-JSON`, prefix `cache:`, TTL 300 s. A changed course or plan drops all of them and the facets through `ResponseCacheService`, at most every 10 s. Report a course on `course:updated:<id>` only with `publishCourseUpdate()`, which waits for that flush. Answers that do not depend on courses take their own prefix (`studolog:`). Every cached answer goes through `Services/answerCache.ts`: compressed, only while Redis is less than half full (the same Redis holds shares, limits and queues and never evicts), and never when a flush ran while the answer was computed.

**Workers** are created with `autorun: false` and started by `scraper.startWorkers()` at the end of `index.ts`, after the migration: a job must never meet the old schema.

**Schedulers** are registered in `src/bullmq.ts` only in production. Anything that depends on the date or the database is computed when the job runs, never in the scheduler payload, which is frozen until the next deploy. Full scrapes run only near a registration ([window](../../docs/api/JOBS.md#registration-window)). In development, use `POST /commands/insis/*` with a Bearer token.

**Course refreshes by visitors** go through `CourseRefreshService`: visitor, course, then the budget all visitors share. Never queue one around it ([ADR 0009](../../docs/adr/0009-insis-breaker-and-refresh-budget.md)).

**ScraperResponseInSISCourseJob** runs in a DB transaction: upsert faculty -> upsert course -> reconcile assessments ->
delete+recreate units+slots; then link study plans -> `publishCourseUpdate()`, also when the page is unchanged. A payload that lacks a section never
erases the stored one, a result older than the row (`scraped_at` against `last_scraped_at`) changes nothing, and a missing course is deleted only on a second report.

**ScraperResponseInSISCatalogJob** compares a complete catalog listing with the stored courses and only queues scrapes. Never delete a course because a listing lacks it ([details](../../docs/api/JOBS.md#courses-that-leave-the-catalog)).

**ScraperResponseInSISStudyPlanJob** writes the plan, its codes and its links in one transaction, then links courses that were saved during it (`linkMissingCourses`).

**Request limits:** every list in a request schema is `listOf(item, max)` and every text has a `max` (`Validations/index.ts`); `requestLimits.test.ts` lists the fields. What a visitor stores for longer goes through `StoredTimetables`.

**MySQL time limits:** a `SELECT` ends after 4 s, below the 10 s of the browser. The limits are in `@kreditozrouti/core/db` and also hold for the MCP server. Migrations use `connectForMigrations()`, which has no limit.

**Error handling:** throw `Errors.unauthorized()` / `Errors.validation(issues)` / `Errors.notFound(msg)` /
`Errors.rateLimited(msg)` / `Errors.unavailable(msg)` anywhere, and let other errors through: `toPublicError` maps them. Never put a caught message into an answer.
429 means that this visitor asked too often, 503 that we cannot serve now.

**Redis:** requests use `redis`, which gives up after 300 ms; BullMQ and jobs use `queueRedis`, which waits. A new feature must say what it does without Redis;
a new limit is a row in `Config/limits.ts` ([ADR 0011](../../docs/adr/0011-readiness-without-the-stores.md)).

**Health:** `/serving` is the process alone and decides about routing; never let it ask MySQL or Redis. Their state is at `/ready`.

**Searches** and anything else heavy on MySQL are wrapped in `withinCapacity`.

**Logs** never hold a request body, a full address, the id of a shared link (`redactPath`) or what a visitor chose. Log an error as `err`, never its message in a field of its own.

**Partner API (`/v1`)** ([reference](../../docs/api/PUBLIC_API.md)):

- Wrap every data route in `partnerApi(scope)`: key, scope, then quota per Consumer (never per key). Quota fails open; the limits of the site follow `Config/limits.ts`.
- Serve only through `VisibilityService`; an empty visible set returns an empty result, because an empty `faculty_ids` filter means "no filter".
- Return the shapes in `packages/types/src/publicApi.ts`, mapped in `Services/V1/PublicMapper.ts`; never DB rows. Lecturer data needs `lecturers:read`.
- Browser origins are per key: `partnerCors` answers for any registered origin, `partnerApi` enforces the key's own; the web CORS allowlist skips `/v1`.
- Issue keys only through `Scripts/partnerKeys.ts` (stored as SHA-256 plus lookup prefix).

**Studolog ratings** are copied into `studolog_ratings` by `RefreshStudologRatingsJob`, a few per minute and once a week per course, as agreed with Studolog: never a burst, never older than needed. Everything that shows, filters or sorts by a rating reads the copy through `StudologService` or the course search, which leave out rows older than 7 days; `GET /courses/:ident/studolog` asks Studolog only for a known course without a fresh row, always through `StudologQuota`, so `API_STUDOLOG_KEY` never reaches the browser. A 404 never replaces a rating we have. On upstream failure answer an uncached 429, not a 5xx, so a Studolog outage never breaks a course row or our availability alerts. Ratings stay out of the partner API and the MCP server.

**Bug reports** (`POST /bug-report`) go to Discord from the server, so the webhook URL never reaches the browser or a log line. `buildBugReportPayload` is the only place that decides what leaves; add nothing that identifies the visitor. Failures answer a `BugReportErrorCode`, never prose.

**Metrics are a contract with deployment/observability.** `http_server_request_duration_seconds`, `bullmq_job_count`,
`worker_*` and `app_build_info` are queried by promtool-tested rules and dashboards, and the Ohlidame stack uses the same
names. Per-consumer partner traffic uses the separate `api_consumer_requests_total` counter, never extra labels on the contract metrics. Everything is in-process (nothing mirrored through Redis); `bullmq_job_count` is reported by the api only, so
scraper replicas never double it. Labels stay bounded: never a course, plan or share id.

---

## Key Docs

| Topic                                                      | Doc                                           |
| ---------------------------------------------------------- | --------------------------------------------- |
| Route overview; exact shapes in shared types and handlers  | [ENDPOINTS.md](../../docs/api/ENDPOINTS.md)   |
| CourseService N+1 pattern, facets, time-conflict filtering | [SERVICES.md](../../docs/api/SERVICES.md)     |
| BullMQ jobs, schedulers, dedup windows                     | [JOBS.md](../../docs/api/JOBS.md)             |
| DB schema and migration workflow                           | [DATABASE.md](../../docs/api/DATABASE.md)     |
| Config, cache, rate-limit, SSE, wide-event logging         | [INTERNALS.md](../../docs/api/INTERNALS.md)   |
| Partner API: keys, scopes, quota, usage, operating it      | [PUBLIC_API.md](../../docs/api/PUBLIC_API.md) |
