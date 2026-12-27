# API database

The API uses Kysely with MySQL. Table interfaces and the `Database` type are defined in [`packages/types/src/db.ts`](../../packages/types/src/db.ts) and re-exported by `apps/api/src/Database/types.ts`. Migrations live in `apps/api/src/Database/migrations/`; `SQLService` applies them at startup.

## Connections

Pool sizes are set in one place, `mysqlPoolOptions` in [`packages/core/src/db/mysql-options.ts`](../../packages/core/src/db/mysql-options.ts), and a query waits when the pool is full. A test checks that all replicas, doubled for a deploy, stay under `max_connections` in the production Compose file; change the pool size, the replicas and that limit together. A larger pool than this brought no more answers in a local load test, so it is not worth the connections it takes.

The web app gives up on a request after 10 s, so [`clients/mysql.ts`](../../apps/api/src/clients/mysql.ts) and the client of the MCP server end sooner, with the limits in [`packages/core/src/db/abandon-reads.ts`](../../packages/core/src/db/abandon-reads.ts): 3 s for a new connection and 4 s for a `SELECT` (`max_execution_time`, plus a limit in the client for a server that does not answer or a table that is locked; the connection of such a read is closed, never used again). It holds for the reads of jobs too. Writes have no limit. Migrations run on a connection of their own without one, because a second starting replica waits in a read until the first has finished.

## Tables

| Table                                    | Purpose                                                                                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `insis_faculties`                        | Faculty identity and public timetable visibility                                                                                     |
| `insis_courses`                          | Course metadata, bilingual syllabus, prerequisites, content hash, scrape time                                                        |
| `insis_courses_assessments`              | Assessment methods and weights                                                                                                       |
| `insis_courses_units`                    | Lecture, exercise, and seminar groups, and whether InSIS lists exceptions to their times                                             |
| `insis_courses_units_slots`              | Scheduled time and place for a unit                                                                                                  |
| `insis_study_plans`                      | Plan metadata                                                                                                                        |
| `insis_study_plans_courses`              | Linked course records and plan categories                                                                                            |
| `insis_study_plans_course_idents`        | Course codes discovered before a course record exists                                                                                |
| `insis_academic_periods`                 | Faculty, year, semester, and level                                                                                                   |
| `insis_academic_schedule_events`         | Dated academic events in a period                                                                                                    |
| `insis_lecturers`                        | Lecturers keyed by InSIS person id (not generated)                                                                                   |
| `insis_courses_lecturers`                | Course-to-lecturer links with role `lecturer` or `guarantor`                                                                         |
| `api_plans`, `api_consumers`, `api_keys` | Partner API quota tiers, partner organisations, and hashed API keys (a key may list the browser origins it can be used from)         |
| `api_usage_hourly`                       | Hourly partner request counts per consumer, key, route template and status class                                                     |
| `studolog_ratings`                       | Our copy of the Studolog rating per course code; null score and difficulty mean the course has none, `checked_at` drives the refresh |

The canonical table names and columns are in the type file and migrations. Course `languages` and `lecturers` are pipe-delimited strings; service code splits them for output and facets. `lecturers` and `guarantors` on a course stay as display strings; `insis_lecturers` and `insis_courses_lecturers` add the InSIS person id for course-level people and are filled by the course job. Unit-level `lecturer` has no person id.

`insis_faculties.schedule_visibility_checked_at` is set when the faculty-timetable job confirms `is_schedule_publicly_visible`. `NULL` means "never confirmed"; the partner API hides such faculties. API keys are stored as a SHA-256 hash plus a plain lookup `prefix`, never the key.

## Time and links

Slot `time_from` and `time_to` are integer minutes from midnight: `08:00` is `480`. The scraper extracts clock strings; the API converts them during persistence. A plan can reference a course code before that course is scraped; later synchronization fills the course link.

## Schema changes

Add a Kysely migration in `apps/api/src/Database/migrations/` and update the matching table interface in `packages/types/src/db.ts`. Keep the API query and response projections in sync. See [engineering setup](../engineering/SETUP.md) for local MySQL.

A release also starts on a database that a newer release has migrated: `createMigrator` passes over executed migrations it has no file for, and runs a pending one even when its date is older than an executed one. Both hold only while migrations expand the schema, which [`migration-lint.mjs`](../../scripts/migration-lint.mjs) checks in CI: drops, renames, type changes, deletes and required columns without a default are refused, in the Kysely builder, in the helpers of `migrations/utils.ts` and in raw SQL.

`createUniqueIndexSafe` passes over an index that exists already and fails when the table holds duplicates. Remove those in the same migration first.

## Writes

A course and a study plan are each written in one transaction. A deadlock repeats the job (`withDeadlockRetry`). After the write the cached answers are dropped, see [response cache](INTERNALS.md).

Every list that is read in pages ends its order with the primary key. MySQL returns equal rows in any order, so without it a row can be on two pages or on none.

## Tests on a real MySQL and Redis

```bash
pnpm test:db                                     # needs Docker
node scripts/test-db.mjs pnpm --filter=@kreditozrouti/api exec vitest run --config vitest.db.config.ts courseSearch   # one file
```

[`scripts/test-db.mjs`](../../scripts/test-db.mjs) starts [`docker-compose.testdb.yml`](../../docker-compose.testdb.yml) under a project name of its own on free ports, runs `src/Tests/db/*.dbtest.ts` of the api and the scraper and removes the containers and volumes, also after a failure. Image, command and limits are taken from the production Compose file. Each test file gets an empty database. The tests are not part of `pnpm test` or `pnpm verify`, which stay offline and without Docker. Put a test there when the answer comes from the server: SQL of a filter, locks, transactions, migrations, expiry of keys.
