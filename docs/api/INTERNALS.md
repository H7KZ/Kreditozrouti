# API internals

## Configuration

`apps/api/src/Config/Config.ts` reads the root or package `.env`. Common settings are `API_PORT` (default 40080), `API_ALLOWED_ORIGINS`, `API_COMMAND_TOKEN`, `MYSQL_URI`, and `REDIS_URI`. The api ends at start with one message that names every missing or invalid one of the port and the two addresses. `API_ALLOWED_ORIGINS` is a comma-separated list; spaces around an origin do not matter. `API_TRUSTED_PROXY_HOPS` is the number of proxies that append to `X-Forwarded-For` (0 in local runs, otherwise 1 by default, 2 in production). Too low and strangers share a limit, too high and a visitor picks the address that is counted. `API_CACHE_DISABLED=true` bypasses the response cache. `API_STUDOLOG_KEY` enables the Studolog course ratings. `DISCORD_BUG_WEBHOOK_URL` enables bug reports; anything but an https Discord webhook URL is ignored with a warning.

## Requests

`apps/api/src/app.ts` installs CORS, Helmet, the health routes, compression, logging, response timing, and metrics before mounting routes. JSON body parsing is route-specific. Controllers validate with co-located Zod schemas; `ErrorHandler` formats `ApiError` responses. `Errors/toPublicError.ts` turns every other error into one: an unreadable or too large body is 400 or 413, a store that is away 503, the rest 500, each with a fixed text. `RetryAfterMiddleware` puts `Retry-After` on every 429 and 503 that has none.

`withCache(300)` wraps the course and plan search routes. Its Redis key hashes method, full route path, and a recursively sorted JSON body. Redis cache failures leave the route usable. A stored course or study plan drops all cached answers and facets (`ResponseCacheService`), at most every 10 s per replica because each flush scans Redis. `course:updated:<id>` is published only after that flush, so a page that reloads on the message never gets the old course; when another course changed less than 10 s earlier, the message is that much later.

Cached answers and facets are stored by `Services/answerCache.ts`, compressed with zstd. Redis runs with `noeviction` and also holds shares, calendars, request limits and the BullMQ queues, so nothing is cached while it is more than half full, nor an answer over 256 KB compressed. Such searches are computed from MySQL until older entries expire.

The public course-refresh limiter permits 3 requests per IP per 10 minutes; the limits per course (1 per 10 minutes) and for all visitors together (150 per 10 minutes, 3,000 a day) follow in `CourseRefreshService`, so a refused visitor costs the others nothing. Optimization permits 50 per IP per 10 minutes. Opening a share or calendar permits 300 per IP per minute, creating one 10 of each and together 20 MB per IP per day; `Services/StoredTimetables.ts` keeps both for 180 days and answers 503 while Redis is more than 85% full, so that the queues and limits keep the rest. Bug reports permit 5 per IP per 10 minutes and 100 per day in total. All limits of the api are one table, `Config/limits.ts`, which also says what happens without Redis: share, iCal and course refresh answer 503, the others are counted in the process. 429 is only for somebody who asked too often. A visitor is an IPv4 address or an IPv6 /64, and every counter lives under `limit:`. In front of the api, one Cloudflare rate limiting rule blocks an address for 10 seconds after 100 searches and study plan requests in 10 seconds; its 429 never reaches our logs or metrics, only the Security Events of the zone. Operator routes check `API_COMMAND_TOKEN`.

Searches and the optimizer share a bound per replica (`Utils/capacity.ts`): 4 at once, of which one address holds at most 3 while others wait, at most 8.5 seconds in line, an answer within 9.5. The browser gives up after 10. A search that had to wait looks into the cache once more, because many students ask the same at once.

Every list and text in a request has a limit (`listOf` and `TextSchema` in `Validations`), checked before its entries are read. A new filter needs one too. A body is UTF-8 and may nest 20 levels, and an answer to a wrong request names at most 20 mistakes.

The partner API (`/v1`) does not use those limiters. `Middlewares/PartnerAuthMiddleware.ts` verifies the API key, checks the scope, and counts the request against the Consumer's Plan through `@kreditozrouti/core/partner-api`, failing open ([ADR 0003](../adr/0003-partner-api-rate-limit-fails-open.md)). See [partner API](PUBLIC_API.md). The MCP server still has its own in-memory limiter.

## Redis clients

`clients/redis.ts` has two. `redis` answers requests: a command fails after 300 ms, or at once while there is no connection. `queueRedis` is for BullMQ and jobs and waits for as long as Redis is away, so never await it in a request.

## Health and shutdown

| Route          | Answers for                                                     | Used by                        |
| -------------- | --------------------------------------------------------------- | ------------------------------ |
| `GET /serving` | The process: 200, or 503 once it is stopping                    | Container healthcheck, Traefik |
| `GET /ready`   | MySQL and Redis: `{status, mysql, redis}`, 503 when one is down | People and alerts              |
| `GET /health`  | The build: version and commit, always 200                       | Deploy gate                    |

The api listens only after it has migrated MySQL and reached Redis, and its workers take jobs only after that. A start that fails, also because the port is taken, ends the process with code 1. Told to stop during the start, it ends at once, or after the migration that is running. When told to stop, it says so at `/serving`, serves on for 5 seconds so that Traefik notices, then closes ([ADR 0011](../adr/0011-readiness-without-the-stores.md)). Idle connections stay open for 95 seconds, longer than Traefik keeps them (90).

## Observability

`apps/api/src/logger.ts` and request/job contexts emit structured Pino events, one per request. They hold no request body, no id of a shared timetable or calendar, and only the network of the visitor (/24 or /48). Of an error they hold the type, message, stack and a few plain facts such as `code`, never the query, command or request attached to it, and values quoted in a message are cut out (`packages/logger/src/serializeError.ts`). `ErrorLogService` keeps the recent errors for `GET /admin/stats` for 24 hours. `apps/api/src/metrics.ts` exposes request duration, queue counts, worker activity, build information, and Node metrics at `GET /metrics`. `operationalMetrics.ts` adds the state of MySQL and Redis and the age of the catalog ([list](../architecture/MONITORING.md#logs-and-metrics)); each is read with a time limit, so the page answers when a store does not. Requests with proxy headers receive 404 on that endpoint. Partner traffic adds `api_consumer_requests_total{consumer,route,status_class}` and `api_quota_store_errors_total`; `consumer` is a handful of hand-issued values and `route` is always a template.

`apps/api/src/Utils/Sse.ts` implements the course-refresh event stream. Which courses clash with a timetable is decided by `timetableClash` in `@kreditozrouti/core/course-search`, in code and not in SQL. Pure time comparison and conversion helpers live in `@kreditozrouti/core/domain`.
