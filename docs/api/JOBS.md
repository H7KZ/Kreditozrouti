# API response jobs and schedules

The API owns `ScraperRequestQueue` and consumes `ScraperResponseQueue`. Both names come from `@kreditozrouti/core/queue`; payloads come from `@kreditozrouti/types`. `apps/api/src/Handlers/ScraperResponseHandler.ts` dispatches results and retries database deadlocks.

## Result handling

| Result type                       | API action                                                                                                                                                                                                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `InSIS:Course`                    | Upsert faculty and course, reconcile assessments, units, slots, and plan links; replace the course's lecturer links (also for unchanged courses, since links are not in the content hash); delete a known course once InSIS reported it missing twice, at least 20 hours apart |
| `InSIS:StudyPlan`                 | Upsert the plan and its course links; preserve course idents until course records exist                                                                                                                                                                                        |
| `InSIS:AcademicSchedule`          | Upsert academic period and reconcile its events                                                                                                                                                                                                                                |
| `InSIS:FacultyTimetable`          | Update the faculty's public timetable flag and stamp `schedule_visibility_checked_at`                                                                                                                                                                                          |
| `InSIS:GapSweep`                  | Add missing links between study plans and stored courses, then find study plan courses with no row for the expected period and enqueue targeted discovery                                                                                                                      |
| `InSIS:Catalog`                   | Compare a [complete listing](#courses-that-leave-the-catalog) with the stored courses of its period; other catalog results change nothing                                                                                                                                      |
| Plan-list, academic-schedule-list | Discovery results; no direct database sync                                                                                                                                                                                                                                     |

`last_scraped_at` of a course is the time its page was read, taken from the result. A result older than the stored row changes nothing, whichever of the two is saved first, and a repeated report of a missing course does not count as its second one. The time is compared again inside the delete, so a page saved meanwhile stays.

Course slots arrive as clock strings and are stored as minutes from midnight. After a course update, the job publishes `course:updated:<id>` through Redis for the scrape-status stream. Each API process listens through one shared Redis subscription (`CourseUpdatesService`).

The workers take jobs only after the migration at start has finished. The response worker runs with concurrency 2 and permits two stall recoveries. Scrape results have eight attempts with exponential backoff from 5 seconds, so they outlast a database that is away for about ten minutes; after the last one the API publishes `failed` for a course, which ends the wait of a visitor. The scheduled checks have five attempts from one minute. See [queue behavior](../scraper/QUEUE.md).

## Production schedules

`apps/api/src/bullmq.ts` registers these BullMQ schedulers only when `ENV` is `production` or `prod`:

| Time             | Job                                                                                                                                                                                                            |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Daily 01:00      | Academic schedules                                                                                                                                                                                             |
| Daily 02:00      | Study plan scrape check, see [registration window](#registration-window)                                                                                                                                       |
| Daily 03:00      | Catalog scrape check, see [registration window](#registration-window)                                                                                                                                          |
| Sunday 00:00     | Faculty timetable visibility                                                                                                                                                                                   |
| Every four hours | Missing-course gap sweep                                                                                                                                                                                       |
| Hourly at :05    | Partner usage flush (own `partner-usage-flush` queue, one job at a time in all replicas together): moves completed hours of Redis usage counters into `api_usage_hourly` and deletes rows older than 13 months |
| Every minute     | Studolog ratings refresh, see [below](#studolog-ratings) (own `studolog-refresh` queue, concurrency 1)                                                                                                         |

### Studolog ratings

`RefreshStudologRatingsJob` looks up at most 10 ratings per run: the courses of the upcoming and the previous semester that have no row in `studolog_ratings`, then the ones checked more than 6 days ago, oldest first. About 3,100 course codes take a little over 5 hours; after that the weekly refresh follows the same spread. Studolog agreed to a copy kept for 7 days and to a gradual weekly refresh, so every run first deletes the rows older than that, and every query leaves them out in case the job did not run. Keep it gradual. `StudologQuota` lets at most 50 requests leave in any 60 seconds, counted by their times and not by a window: 10 are reserved for this job and 40 for visitors who open a course that was not looked up yet. A course whose lookup fails is left out for 6 hours (Redis sorted set `studolog:failed`), so one broken code cannot hold up the others. When Studolog is limited or down, all lookups pause and the rest of the run asks for nothing; a refused key (401, 403) pauses them for an hour. The old rating stays until a lookup succeeds or it is 7 days old. A 404 for a course that has a rating counts as a failed lookup, so one bad answer cannot erase it; the course has no rating only once the old one has ended. After three answers in a row that say nothing usable, all lookups pause too. Without `API_STUDOLOG_KEY` the job only deletes.

### Registration window

The two checks run every day but queue a full scrape only while a course registration is near: from two weeks before the `Registrace` event of the academic calendar starts until two weeks after it ends, and on through the rounds of enrolment (`Zápis - N. kolo`) and `Změny v zápisech` (`getRegistrationScrapePeriods` in `packages/core/src/domain/registration.ts`). The catalog is scraped for exactly the periods that are open, the study plans for the last four years. Only calendars of faculties with study plans count. If the calendar holds no current or future registration, the checks fall back to January, February and June to September.

The gap sweep runs all year and looks for courses that a study plan lists but that have no row for the open periods, or for the upcoming period when none is open. A row for another semester does not count as present. Most of the courses it looks for are simply not taught in that semester, so `missing_count` in its log never drops to zero; it only queues the ones InSIS lists.

Both run in the API, so their payload is computed when they run. A payload stored in a scheduler is frozen until the next deploy.

### Courses that leave the catalog

InSIS cancels courses and gives some a new id, and such a row would never be read again. So a full catalog scrape also reports the listing of each period of which every search of every faculty succeeded, and `ScraperResponseInSISCatalogJob` queues the stored courses of that period that are not listed. They are ordinary course jobs in bulk, behind the listed ones and under the same limits. The listing deletes nothing: a course goes only when its own page is reported missing twice, at least 20 hours apart.

A listing that misses more than 10 % of the stored courses is taken as not whole and queues nothing. It is counted in `catalog_listings_total{outcome="refused"}`, with the numbers in the log of the job (`listing_LS_2026`); two such nights raise [CatalogListingRefused](../runbooks/alerts.md#cataloglistingrefused). Only expected periods are compared, so nothing is asked about old semesters. Gap sweeps and scrapes of single faculties report no listing.

### Data that is never overwritten by a bad page

- A study plan without courses, a calendar without events, or a course page without a timetable or assessment section keeps what is stored.
- Without the English version of a course page, the stored English texts and assessment names stay.
- Full-time and part-time plans of one program share the code and are stored separately (the key includes the mode of study). Fields of a program are separate plans too, named by the `Obor:` row.
- A plan links each course code to its newest row (LS follows ZS in the same academic year). A plan scrape links the courses already stored and refreshes their group and category; a course scrape checks the links again, also for an unchanged course. A plan and a new course saved at the same moment cannot see each other, so the plan job looks for missing links once more after its commit, and the gap sweep does it for all plans (`linkMissingCourses`).

Development scrapes use [operator commands](ENDPOINTS.md#operator-routes).
