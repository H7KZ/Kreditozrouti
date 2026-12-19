# Scraper - AGENTS.md

> Full reference: [docs/scraper/](../../docs/scraper/README.md)

---

## Directory Structure

```
apps/scraper/src/
├── index.ts / bullmq.ts
├── metrics.ts                # prom-client + /metrics on :9101 per replica: worker metrics, scraper_silent_failures_total
├── Config/Config.ts          # Env vars, InSIS URLs
├── Context/LoggerJobContext.ts
├── Errors/InSISErrors.ts     # InSISNetworkError, InSISParseError, InSISRateLimitError, InSISRateLimitWaitError
├── Handlers/ScraperRequestHandler.ts  # Routes jobs by type
├── Jobs/                     # One file per job type
├── Services/
│   ├── QueueService.ts
│   ├── InSISHTTPClientService.ts
│   ├── InSISRateLimitService.ts   # Global Redis token bucket for outbound InSIS requests
│   ├── ExtractInSISCatalogService.ts
│   ├── ExtractInSISCourseService.ts
│   └── ExtractInSISStudyPlanService.ts
└── Utils/                    # ConcurrencyUtils, HTTPUtils, HTMLUtils, InSISUtils
```

---

## Job Routing

`Handlers/ScraperRequestHandler.ts` maps all eight request job names to their `Jobs/` handlers. See [job flows](../../docs/scraper/JOBS.md) for input and output behavior.

---

## Critical Invariants

**Failure behavior:** `ScraperRequestHandler` rethrows job errors. The request queue retries failed jobs up to three attempts with exponential backoff; rate-limit errors may delay a job. Throw on a failed request or a page without its required parts; call `recordSilentFailure(jobType)` only for a problem that should not stop the rest of the job.

**Worker concurrency: 1** (serial per worker process). InSIS rate limits are the real constraint, not CPU.

**Global InSIS rate limit** ([details](../../docs/scraper/QUEUE.md#insis-rate-limit)): every outbound InSIS request,
retries included, awaits `acquireInSISRequestSlot()` (`Services/InSISRateLimitService.ts`), one Redis token bucket
shared by all replicas. It fails closed. A 429, or a 503 with `Retry-After`, pauses all replicas through Redis; jobs turn `retryAfter` into
`InSISRateLimitError`. Bulk requests carry a priority so manual refreshes run first. Never add a `SCRAPER_CONCURRENCY` env var or any other concurrency knob: the
fan-out layers multiply, so only this global limit bounds the total
([ADR 0002](../../docs/adr/0002-global-insis-rate-limit-not-a-concurrency-knob.md)). The `*_CONCURRENCY` constants in
`Jobs/` are throughput tuning, not safety limits.

**Schedulers are in the API**, not the scraper. The scraper is a pure consumer - it never schedules its own jobs.

**Response types** (`ScraperInSISCourse`, `ScraperInSISStudyPlan`) are defined in `../../packages/types/src/queue.ts` and used by
both the scraper (producer) and the API (consumer).

---

## Extraction Review Rule

After any change to extraction logic:

1. **Check** existing fixture coverage in `src/Tests/`
2. **Raise** `COURSE_EXTRACTOR_VERSION` when a course change alters stored data, or unchanged pages keep the old values
3. **Regenerate** with `pnpm test:regen` and read the fixture diff; every changed line must be intended
4. **Run** the scraper and API tests

Fixtures live at repo root `fixtures/` - named `*.scraper.json` (scraper output) and `*.db.json` (API parsing output).

**Every silent failure is counted.** A job that goes on after an InSIS error or an empty result calls
`recordSilentFailure(jobType)` (`src/metrics.ts`), because BullMQ records it as a success. Each replica serves its own
`/metrics` on `SCRAPER_METRICS_PORT` (9101, matching the compose `prometheus.io/port` label); keep one worker process per
container, since cluster forks would share the port.

---

## Key Docs

| Topic                                                                | Doc                                               |
| -------------------------------------------------------------------- | ------------------------------------------------- |
| Every job type: input, output, flow                                  | [JOBS.md](../../docs/scraper/JOBS.md)             |
| How each service parses InSIS HTML                                   | [EXTRACTION.md](../../docs/scraper/EXTRACTION.md) |
| Queue topology, dedup, retry policy                                  | [QUEUE.md](../../docs/scraper/QUEUE.md)           |
| Type overview; exact payloads in `../../packages/types/src/queue.ts` | [TYPES.md](../../docs/scraper/TYPES.md)           |
| Utils, logger context, concurrency                                   | [INTERNALS.md](../../docs/scraper/INTERNALS.md)   |
