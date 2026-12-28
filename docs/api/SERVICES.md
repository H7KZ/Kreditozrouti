# API services

Controllers validate requests and call services in `apps/api/src/Services/`. Shared request and response types live in `@kreditozrouti/types`.

## Course search

The search logic lives in [`packages/core/src/course-search/`](../../packages/core/src/course-search/index.ts) (`@kreditozrouti/core/course-search`), so the web app, the partner API and the MCP server share one implementation. Every method takes the Kysely `db` as its first argument. `apps/api/src/Services/CourseService.ts` binds it to the API's MySQL client and wraps facets with the Redis cache:

| Module                          | Responsibility                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------ |
| `CourseFilterBuilder`           | Builds SQL predicates and only joins tables needed by active filters                       |
| `CourseQueryService`            | Counts matches, pages course IDs, then loads relations in batches                          |
| `CourseFacetService`            | Counts values against the other active filters                                             |
| `resolveFilters`                | Works out `exclude_times`, `completed_course_idents` and `search` once for a whole request |
| `timetableClash`                | Finds the courses that cannot fit next to `exclude_times`                                  |
| `courseText`                    | Finds the courses that hold a text, the best first                                         |
| `CourseCacheService` (API only) | Caches facet results in Redis; core cannot import Redis                                    |

The batched relation queries avoid a query per course. A class on a single date is always served with the frequency `single`. Who last edited a page in InSIS (`last_modified_by`) is stored but never served. `exclude_times` keeps a course when one whole class of every kind it teaches (lecture, exercise, seminar) fits next to the excluded times; courses without published times also remain. The decision is made by `courseFits` in `@kreditozrouti/core/domain`, the rule the timetable, the optimizer and the MCP tools use, never in SQL. An entry with a `course_id` is ignored for that course, because another of its classes would replace it. `include_times` compares a class on a single date by the weekday of the date. An entry with a date finds the weekly classes of its weekday and the classes on that very date. `campuses` matches slot locations by the prefixes in `CAMPUS_LOCATION_PREFIXES` (the ones `getCampus` uses) on the same joined slot as `include_times`, so both must hold for one slot. `completed_course_idents` hides those courses only. What a completed course requires or rules out is in the `blocked_by_*`, `excluded_after_*` and `concurrent_exclusion_*` fields, which `parsePrerequisites` reads from the InSIS sentence each time a course is served. `title` needs every word in the name or the code, in any order, and also finds a code written with spaces or dashes. `search` finds everything `title` finds and the courses with every word in the names or the syllabus. Words of three letters come from the full-text index, also as a beginning. The index holds no shorter ones, so words of two letters are read from the texts as whole words, about 10 ms for a thousand courses; that is why the text is looked for once and not in each of the fifteen queries of a request. `mode_of_completions` takes `not_stated` for courses InSIS gives no completion. A study plan links each course code to its newest row. With plan IDs alone, those linked rows are the result; with plan IDs and a semester or year, the rows of that period are matched by course code.

`parsePrerequisites` in `@kreditozrouti/core/domain` reads the prerequisite text of InSIS as a condition with brackets, `a`, `nebo` and `nelze`, each time a course is served. The four `*_idents` lists name every course the condition mentions; `blocked_by_mode` says whether all of the required ones are needed (`all`), one is enough (`any`), or only the original text can tell (`mixed`). Completed courses hide only themselves: a student may have marked just some, so conditions are shown and not decided. The JSON columns of a course row, `required_course_groups` among them, are still written for the release before this one, in case it has to be put back.

## Study plan search

`StudyPlanService.ts` delegates to `StudyPlan/` filter, query, facet, and cache modules. It counts and pages plan IDs, loads faculty and course relations in batches, then assembles the response. Every facet leaves out its own filter and reflects all others, also when plans are searched by a course they list.

## Scraping and optimization

`ScraperService.ts` enqueues catalog, course, plan, academic schedule, and faculty timetable work. It also retries failed jobs. `ScraperGapSweeperService.ts` identifies study-plan course idents absent from the course table and triggers targeted discovery.

The optimizer lives in `@kreditozrouti/core/services/OptimizerService` and is shared with the MCP server; `OptimizeController` calls it with the API's MySQL client. It loads candidate courses through the shared course search and calls the pure solver in `@kreditozrouti/core/domain`. It places whole classes with all their meetings, never single slots; `domain/courseFit` decides which classes can be placed at all, and the web app uses the same functions. Build mode ranks conflict-free schedules; when there is none, `failure` says why and the answer lists timetables that clash only on single dates. The website also gets the best schedule without each single course (`removal_candidates`), beside full schedules too; the MCP server gets it only when there is no full one. Courses without published times are named in `unscheduled_courses` and are part of no schedule. Each meeting of a proposal carries the `note` of its class, which often says for whom the class is reserved. Explore mode tries each additional course against the base selection. Request and result fields are defined in [`packages/types/src/optimizer.ts`](../../packages/types/src/optimizer.ts).

`SQLService.ts` runs migrations and seeds at startup.
