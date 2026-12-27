# Scraper internals

## Startup and configuration

`apps/scraper/src/index.ts` starts worker processes. `apps/scraper/src/bullmq.ts` connects the request worker and response producer. `apps/scraper/src/Config/Config.ts` reads the root or package `.env`; InSIS URLs are code defaults. Key settings are `REDIS_URI`, optional `REDIS_PASSWORD`, `ENV`, and the `INSIS_RATE_LIMIT_*` values described in [queue behavior](QUEUE.md#insis-rate-limit).

## HTTP and extraction helpers

`InSISHTTPClientService` wraps Axios GET/POST calls, standard headers, error metadata, one repeat, a time limit for the whole request, and a check that the URL belongs to InSIS. It follows no redirects and tells `InSISBreakerService` whether each answer was usable. Every outbound attempt acquires a Redis rate-limit slot in a request interceptor. `InSISRateLimitService` uses one atomic Redis Lua token bucket across replicas; it delays the job when the wait cap or Redis availability prevents safe pacing.

`HTMLUtils.ts` centralizes Cheerio cleanup. `HTTPUtils.ts` builds InSIS request headers. `ConcurrencyUtils.ts` bounds fan-out inside discovery jobs. These concurrency settings improve throughput; the Redis token bucket controls total outbound rate.

## Errors and observability

`InSISErrors.ts` defines network and parse errors, and `InSISRateLimitError` for "no request now". `ScraperRequestHandler` records job-wide Pino events through `LoggerJobContext`, rethrows retryable failures, and delays jobs during a [pause](QUEUE.md#pauses). Individual jobs may log and return `null` for best-effort work.

Each replica serves `/metrics` on `SCRAPER_METRICS_PORT` (default 9101), including the worker metrics, the silent-failure metrics, `scraper_insis_responses_total` by HTTP status, and the state of the [breaker](QUEUE.md#pauses).

`src/Tests/insisGuest.test.ts` runs the real job handler against a local server that plays InSIS and counts what reaches it, with hours passing on a virtual clock. Extend it when you change retries, pauses or requests. Keep one worker process per container when using that port.
