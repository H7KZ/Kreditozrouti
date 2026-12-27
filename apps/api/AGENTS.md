# API - AGENTS.md

> Full reference: [docs/api/](../../docs/api/README.md)

---

## Directory Structure

```
apps/api/src/
├── index.ts / app.ts / bullmq.ts
├── metrics.ts      # prom-client: request histogram, bullmq_job_count, worker metrics, proxy-guarded /metrics
├── clients/        # mysql, redis, i18n, mailer
├── Config/         # Config.ts - env vars
├── Controllers/    # BugReport, Courses, StudyPlans, Scraper, Commands, Optimize, Share, ICal, Admin, V1 (partner API)
├── Services/       # Course, study-plan, scraper, optimization, and calendar logic; Partner/ (key auth, Redis/MySQL adapters), V1/ (public catalogue)
├── Database/       # types.ts + migrations/
├── Jobs/           # Scraper response jobs, gap sweep, daily registration scrape check, Studolog ratings refresh
├── Handlers/       # ScraperResponseHandler, ErrorHandler, ProblemHandler (/v1 problem+json)
├── Routes/         # BugReport, Courses, StudyPlans, Share, Optimize, ICal, Commands, Admin, V1
├── Middlewares/    # CacheMiddleware, RateLimitMiddleware, CommandMiddleware, LoggerMiddleware, PartnerAuthMiddleware
├── Errors/         # ApiError + Errors factory
├── Scripts/        # partnerKeys.ts - operator CLI for partner consumers and API keys
└── Utils/          # Sse.ts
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

**Cache invalidation:** `CacheMiddleware` uses SHA-256 of `METHOD:full-route-path:sorted-body-JSON`, prefix `cache:`, TTL 300 s. A changed course drops all of them through `flushResponseCaches()`, at most every 10 s. Answers that do not depend on courses take their own prefix (`studolog:`). Every cached answer goes through `Services/answerCache.ts`: compressed, and only while Redis is less than half full, because the same Redis holds shares, limits and queues and never evicts.

**Schedulers** are registered in `src/bullmq.ts` only in production. Anything that depends on the date or the database is computed when the job runs, never in the scheduler payload, which is frozen until the next deploy. Full scrapes run only near a registration ([window](../../docs/api/JOBS.md#registration-window)). In development, use `POST /commands/insis/*` with a Bearer token.

**ScraperResponseInSISCourseJob** runs in a DB transaction: upsert faculty -> upsert course -> reconcile assessments ->
delete+recreate units+slots -> link study plans -> flush caches -> `redis.publish('course:updated:{id}')`. A payload that lacks a section never
erases the stored one, and a missing course is deleted only on a second report.

**Error handling:** throw `Errors.unauthorized()` / `Errors.validation(issues)` / `Errors.notFound(msg)` /
`Errors.internal(msg)` anywhere - `ErrorHandler` catches all `ApiError` instances.

**Partner API (`/v1`)** ([reference](../../docs/api/PUBLIC_API.md)):

- Wrap every data route in `partnerApi(scope)`: key, scope, then quota per Consumer (never per key). Quota fails open; the internal per-IP limiters do not.
- Serve only through `VisibilityService`; an empty visible set returns an empty result, because an empty `faculty_ids` filter means "no filter".
- Return the shapes in `packages/types/src/publicApi.ts`, mapped in `Services/V1/PublicMapper.ts`; never DB rows. Lecturer data needs `lecturers:read`.
- Browser origins are per key: `partnerCors` answers for any registered origin, `partnerApi` enforces the key's own; the web CORS allowlist skips `/v1`.
- Issue keys only through `Scripts/partnerKeys.ts` (stored as SHA-256 plus lookup prefix).

**Studolog ratings** are copied into `studolog_ratings` by `RefreshStudologRatingsJob`, a few per minute and once a week per course, as agreed with Studolog: never a burst, never older than needed. Everything that shows, filters or sorts by a rating reads the copy through `StudologService` or the course search; `GET /courses/:ident/studolog` asks Studolog only for a course without a row, so `API_STUDOLOG_KEY` never reaches the browser. On upstream failure answer an uncached 429, not a 5xx, so a Studolog outage never breaks a course row or our availability alerts. Ratings stay out of the partner API and the MCP server.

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
| Gmail SMTP account and credentials                         | [GMAIL.md](../../docs/setup/GMAIL.md)         |
