# Scraper jobs

`ScraperRequestHandler` selects a job by the payload's `type`. The API schedules discovery jobs; scraper jobs may enqueue narrower work through `QueueService`.

| Request type              | What it does                                                                              | Result                             |
| ------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------- |
| `InSIS:Catalog`           | Search each faculty in its own periods for course URLs; optionally queue matching courses | Catalog URL list                   |
| `InSIS:Course`            | Read Czech and English syllabus pages, assessments, timetable, and plan links             | Course data, or a not-found marker |
| `InSIS:StudyPlans`        | Walk plan navigation and optionally queue individual plans                                | Plan URL list                      |
| `InSIS:StudyPlan`         | Parse one plan and its course codes, groups, and categories                               | Plan data                          |
| `InSIS:AcademicSchedules` | Discover faculties and periods                                                            | Counts plus per-period jobs        |
| `InSIS:AcademicSchedule`  | Parse dated events in one period                                                          | Schedule and events                |
| `InSIS:FacultyTimetables` | Discover faculty timetable pages                                                          | Count plus per-faculty jobs        |
| `InSIS:FacultyTimetable`  | Decide whether a faculty timetable is publicly visible                                    | Faculty ident and visibility flag  |

The source of truth for request and result fields is [`packages/types/src/queue.ts`](../../packages/types/src/queue.ts). Catalog and plan discovery can filter faculties or periods. The catalog also supports `allowed_idents`, used for targeted missing-course sweeps.

Course jobs hash both language versions of the page together with `COURSE_EXTRACTOR_VERSION` and the API skips a row whose hashes did not change. **Raise that version whenever an extraction change alters stored data.** Otherwise rows of unchanged pages keep what the old extractor produced: in autumn 2026 InSIS shortened its labels, courses scraped before the extractor caught up lost fields such as the completion type, and their unchanged hashes kept them that way.

A missing course produces `course: null`. The API deletes the record only after a second report at least 20 hours later.

## Failure behavior

A failed request and a page that lost what every page has (course code, faculty, period, timetable section; faculties on a discovery page) are thrown, so BullMQ retries the job and the failure shows in `worker_jobs_total`. A rate-limit response moves the job to BullMQ's delayed set using its retry-after value.

Problems that should not stop the rest of a job are counted in `scraper_silent_failures_total` instead: one failed catalog search or plan branch, a catalog or plan walk that found nothing at all, a study plan without courses, and a calendar without events. A global outbound limiter can refuse a request when its wait cap is exceeded or Redis is unavailable; it does not send that request to InSIS.

See [queue behavior](QUEUE.md) for attempts, delays, and deduplication.
