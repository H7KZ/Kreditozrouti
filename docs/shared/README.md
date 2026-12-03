# Shared packages

The former `shared/` package is now split between `packages/types/` and `packages/core/`.

| Package                                                     | Owns                                                                          | Used by                                       |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------- |
| [`@kreditozrouti/types`](../../packages/types/src/index.ts) | Domain values and types, HTTP DTOs, queue payloads, database types            | API, web, scraper, MCP                        |
| [`@kreditozrouti/core`](../../packages/core/package.json)   | Reusable domain functions, queue names, HTTP helpers, database query services | API, web (browser-safe exports), scraper, MCP |

`@kreditozrouti/core/course-search` holds the shared course query, filter and facet logic (database client injected; no Redis). `@kreditozrouti/core/partner-api` is node-only (API keys, quota, usage counters behind store ports) and must not be imported by the web bundle. Import shared types from `@kreditozrouti/types`. Import reusable functions from a specific `@kreditozrouti/core/*` export. The web bundle uses browser-safe core exports and never imports `core/db` or `core/services`.

- [Domain code](DOMAIN_CODE.md) - where domain types, time and conflict rules live
- [HTTP](HTTP.md) - API request and response contracts
- [Queue](QUEUE.md) - job names and payloads
