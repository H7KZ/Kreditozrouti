# API services

Controllers validate requests and call services in `apps/api/src/Services/`. Shared request and response types live in `@kreditozrouti/types`.

## Course search

The search logic lives in [`packages/core/src/course-search/`](../../packages/core/src/course-search/index.ts) (`@kreditozrouti/core/course-search`), so the web app, the partner API and the MCP server share one implementation. Every method takes the Kysely `db` as its first argument. `apps/api/src/Services/CourseService.ts` binds it to the API's MySQL client and wraps facets with the Redis cache:

| Module                          | Responsibility                                                       |
| ------------------------------- | -------------------------------------------------------------------- |
| `CourseFilterBuilder`           | Builds SQL predicates and only joins tables needed by active filters |
| `CourseQueryService`            | Counts matches, pages course IDs, then loads relations in batches    |
| `CourseFacetService`            | Counts values against the other active filters                       |
| `slotConflict`                  | Time-conflict predicates used by `exclude_times`                     |
| `CourseCacheService` (API only) | Caches facet results in Redis; core cannot import Redis              |

The batched relation queries avoid a query per course. `exclude_times` retains a course when at least one available slot avoids the excluded time; courses without slots also remain. `campuses` matches slot locations by the prefixes in `CAMPUS_LOCATION_PREFIXES` (the ones `getCampus` uses) on the same joined slot as `include_times`, so both must hold for one slot. `completed_course_idents` applies prerequisite and exclusion rules parsed by `PrerequisiteParser.ts`. A study plan links each course code to its newest row. With plan IDs alone, those linked rows are the result; with plan IDs and a semester or year, the rows of that period are matched by course code.

`PrerequisiteParser` reads the prerequisite text of InSIS as a condition with brackets, `a`, `nebo` and `nelze`. The four `*_idents` lists name every course the condition mentions. `required_course_groups` says which completed courses are certainly needed: one out of each group. A condition that completed courses cannot decide (a faculty, a program, a course that may be taken at the same time) requires nothing, so `completed_course_idents` never hides such a course.

## Study plan search

`StudyPlanService.ts` delegates to `StudyPlan/` filter, query, facet, and cache modules. It counts and pages plan IDs, loads faculty and course relations in batches, then assembles the response. Facet counts reflect the other active filters.

## Scraping and optimization

`ScraperService.ts` enqueues catalog, course, plan, academic schedule, and faculty timetable work. It also retries failed jobs. `ScraperGapSweeperService.ts` identifies study-plan course idents absent from the course table and triggers targeted discovery.

The optimizer lives in `@kreditozrouti/core/services/OptimizerService` and is shared with the MCP server; `OptimizeController` calls it with the API's MySQL client. It loads candidate courses through the shared course search and calls the pure solver in `@kreditozrouti/core/domain`. Build mode ranks conflict-free schedules and possible one-course removals. Explore mode tries each additional course against the base selection. Request and result fields are defined in [`packages/types/src/optimizer.ts`](../../packages/types/src/optimizer.ts).

`SQLService.ts` runs migrations and seeds at startup. `EmailService.ts` uses Gmail SMTP only when both `GOOGLE_USER` and `GOOGLE_APP_PASSWORD` are set; see [Gmail setup](../setup/GMAIL.md).
