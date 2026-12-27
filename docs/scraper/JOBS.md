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

The source of truth for request and result fields is [`packages/types/src/queue.ts`](../../packages/types/src/queue.ts). Catalog and plan discovery can filter faculties or periods. The catalog also supports `allowed_idents`, used for targeted missing-course sweeps, and `report_listing`, which adds one result with every course id of each period once all its searches succeeded, see [courses that leave the catalog](../api/JOBS.md#courses-that-leave-the-catalog).

Course jobs hash what they extracted from both language versions of the page, together with `COURSE_EXTRACTOR_VERSION`, and the API skips a row whose hashes did not change. The page itself is not hashed, because InSIS prints a random id into every one. The URL is left out too. A change in the extractor therefore changes the hash by itself. **Raise the version when the API starts to store the same extracted data differently**, such as another reading of the week labels; otherwise rows of unchanged courses keep the old form. Courses scraped during a rollback are repaired by hand or by raising it, see the [runbook](../runbooks/rollback-and-recovery.md#courses-scraped-during-a-rollback).

Every course result carries `scraped_at`, the time just before the page was requested; the API ignores a result older than the stored row. An English page that does not name the course is dropped, and the API keeps the stored English texts.

A missing course produces `course: null`. The API deletes the record only after a second report at least 20 hours later.

The walk through the study plans asks for no page twice. When it has to leave InSIS alone, it stores in the data of its job which pages are read and what they listed, and goes on there after the pause. Pages that failed before the pause are asked for again.

## Failure behavior

A failed request and a page that lost what every page has (course code, faculty, period, one of the labels InSIS prints on every syllabus, the timetable section with its known columns, days and times; code, faculty, semester, year and mode of study of a study plan; faculties on a discovery page) are thrown, so BullMQ retries the job and the failure shows in `worker_jobs_total`. A page without entries is accepted only when it has the title InSIS gives such pages. While InSIS is [left alone](QUEUE.md#pauses), jobs move to BullMQ's delayed set.

Problems that should not stop the rest of a job are counted in `scraper_silent_failures_total` instead: one failed catalog search or plan branch, a catalog or plan walk that found nothing at all, a study plan without courses, and a calendar without events.

See [queue behavior](QUEUE.md) for attempts, delays, and deduplication.
