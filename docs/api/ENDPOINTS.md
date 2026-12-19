# API endpoints

The route declarations in `apps/api/src/Routes/` and schemas beside their controllers are authoritative. JSON validation errors use HTTP 403 with `type: "VALIDATION"`. Most data responses use `{ data, facets, meta }`, where `meta` contains `limit`, `offset`, `count`, and `total`.

## Public routes

| Method and path                  | Purpose                                       | Request or response                                       |
| -------------------------------- | --------------------------------------------- | --------------------------------------------------------- |
| `POST /courses`                  | Search courses and return facets              | `CoursesFilter` to `CoursesResponseDTO`                   |
| `POST /study_plans`              | Search plans and return facets                | `StudyPlansFilter` to `StudyPlansResponseDTO`             |
| `POST /study_plans/courses`      | Courses in selected plans                     | `StudyPlanCoursesFilter` to `StudyPlanCoursesResponseDTO` |
| `POST /optimize`                 | Solve a timetable                             | `OptimizeRequest` to `OptimizeResponseDTO`                |
| `GET /courses/:ident/studolog`   | Student ratings from Studolog                 | `StudologStatsResponseDTO`                                |
| `POST /courses/:id/scrape`       | Queue a course refresh                        | `202 { jobId }`                                           |
| `GET /courses/:id/scrape/status` | Watch refresh status                          | Server-sent events                                        |
| `POST /share`                    | Save 1-50 selected units                      | `201 { id }`                                              |
| `GET /share/:id`                 | Load selected units                           | `{ units }`                                               |
| `POST /ical`                     | Save units, slot settings, and semester dates | `201 { id }`                                              |
| `GET /ical/:id`                  | Download calendar                             | `text/calendar`                                           |
| `POST /bug-report`               | Send a bug report to the maintainers' Discord | `BugReportRequest` to `BugReportResponse`                 |
| `GET /health`                    | Health check                                  | `200` `{status, version, commit}`                         |

The three search routes use a 300-second Redis cache. Search filters use `limit` and `offset`, not page numbers. The course filter supports text, faculty, period, language, lecturer, study plan, ECTS, delivery/completion mode, assessment, and included/excluded times. See [`packages/types/src/http.ts`](../../packages/types/src/http.ts) for exact fields. Times are minutes from midnight.

`POST /optimize` accepts `course_ids`, `constraints`, and `mode: "build" | "explore"` (default `build`). Explore mode also accepts `explore_course_ids`. The response has `full_candidates`, `removal_candidates`, `partial`, `pool_truncated`, and optional `explore_results`. The solver considers the first 30 base courses and sets `pool_truncated` when more were sent (a request may carry up to 300); explore mode takes up to 20 explored courses. See [`packages/types/src/optimizer.ts`](../../packages/types/src/optimizer.ts). The route allows 50 requests per 10 minutes per IP.

`GET /courses/:ident/studolog` answers from our copy of the ratings (`studolog_ratings`) and asks `https://api.studolog.cz/api/v1/subjects/:ident/stats` only for a course that was never looked up, so the partner key stays on the server and visitors' IP addresses never reach Studolog. It answers `{ stats: null }` when `API_STUDOLOG_KEY` is empty, the subject is unknown or unrated, or it is an International Week subject (the ident is reused for a different topic each run). Answers are cached for 300 seconds, and only uncached ones count toward the limit of 30 per minute per IP. Studolog allows 60 requests per minute per key; all API replicas share a quota of 50 in Redis, and a spent quota answers an uncached 429. When Studolog fails, returns 429, or takes longer than 3 seconds, the route answers an uncached 429 and pauses all lookups for `Retry-After` or 30 seconds, so a blip is never stored as "unrated". A refusal of one subject (400, 410, 414, 422) or an answer we cannot read also gives the 429, without the pause. A [background job](JOBS.md#studolog-ratings) fills and refreshes the copy.

`POST /courses` carries the same rating as `studolog` on every course: null for a course without one, missing when it was not looked up yet. `studolog_min_score` (1 to 5, compared with the score rounded to one decimal), `studolog_difficulties` and `sort_by: 'studolog'` (unrated courses last) use the copy too, so a course that was not looked up yet counts as unrated there. Ratings are not part of the partner API or the MCP server.

The scrape trigger allows 3 requests per 10 minutes per IP and 1 per course. Its status stream sends `progress`, then `complete` after the database update, or `error` when the scraper gives up or after five minutes. The stream allows 30 connections per 10 minutes per IP. Share and iCal records expire after 180 days of inactivity; reading a record renews its expiry.

`POST /bug-report` posts `{ message, path }` to a Discord webhook and answers `202 { ok: true }` or `{ ok: false, code }` with `invalid` (422), `rate-limited` or `daily-budget` (429), `disabled` (404, no webhook configured), or `delivery-failed` (424, not a 5xx, because a Discord outage is not ours). One address may send 5 reports per 10 minutes, and all visitors together 100 per day. The payload holds only the text, the page path, and the API version. The server removes share and calendar ids, e-mail addresses, phone numbers, and IP addresses from it, and mentions cannot ping anyone (`Services/BugReport/BugReportPayload.ts`).

## Operator routes

The catalog and study plan commands refuse an unknown or invalid option instead of starting a full scrape, and the URL commands take only `https://insis.vse.cz` addresses. All `/commands/*` routes and `GET /admin/stats` require `Authorization: Bearer <API_COMMAND_TOKEN>`.

| Method and path                           | Action                                             |
| ----------------------------------------- | -------------------------------------------------- |
| `POST /commands/insis/catalog`            | Discover and optionally queue course pages         |
| `POST /commands/insis/course`             | Scrape one course URL                              |
| `POST /commands/insis/studyplans`         | Discover and queue study plans                     |
| `POST /commands/insis/studyplan`          | Scrape one plan URL                                |
| `POST /commands/insis/academic-schedules` | Refresh academic schedules                         |
| `POST /commands/insis/faculty-timetables` | Refresh public timetable flags                     |
| `POST /commands/insis/sweep`              | Find missing courses and trigger targeted scraping |
| `POST /commands/insis/retry-failed`       | Retry failed course or plan jobs                   |
| `GET /admin/stats`                        | Queue and database statistics                      |

`GET /metrics` exposes Prometheus metrics to internal monitoring. Proxy-header requests receive 404.

## Partner routes

`/v1/*` is a separate, versioned contract for approved partners: API-key auth, per-consumer quota, REST `GET`s, and RFC 9457 errors with 422 for validation. It is not the web app's API. See [partner API](PUBLIC_API.md).

## Errors

The shared `ApiError` shape is `{ type, message, details? }`. Its factories return 401 (unauthorized), 403 (forbidden, and validation on internal routes), 404 (not found), 422 (validation, `/v1` only), 429 (rate limited), or 500 (internal). Internal rate limiters return 429 with `type: "RATE_LIMITED"`. `/v1` renders the same `ApiError` as `application/problem+json` through `ProblemHandler`.
