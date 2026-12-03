# SEC-05: API request bounds

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-05", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `apps/api/AGENTS.md`
- `docs/api/INTERNALS.md`
- `docs/adr/0003-partner-api-rate-limit-fails-open.md`

**Why this chunk exists:** Redis runs with 256 MB and `noeviction` (`deployment/production/docker-compose.production.yml:457-460`). Cache-busting `POST /courses` (no limiter, `CoursesRoutes.ts:17`; up to 500 rows, `CoursesController.ts:52`) and large share/iCal bodies (180-day TTL) can fill it, which stops BullMQ and turns the fail-closed limiters into 429s.

## Scope

- Per-IP limiters on `/courses` and `/study_plans`, placed after the cache so cache hits are free, and failing **open** with a log line (the cache already tolerates Redis errors, `CacheMiddleware.ts:30-38`; a fail-closed limiter would turn a full Redis into a main-page outage).
- A per-IP limiter on share GET. **No** per-IP limiter on iCal GET: calendar providers poll subscriptions from shared datacenter IPs.
- `.max()` on every array and free-text string in the zod schemas of `CoursesController`, `StudyPlansController`, `StudyPlanCoursesController`, `OptimizeController`, `ICalCreateController`, `ShareCreateController`. Size them from what `apps/web` actually sends, with headroom; list the chosen bounds in the report.
- About 32 kB JSON body limit on the share and iCal create routes (`ParserMiddleware.ts`).
- New limiter keys use the `rl:` prefix from SEC-04.

## Out of scope

- SSE (SEC-06).
- Partner `/v1` (SEC-12).
- Log changes (SEC-09).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `apps/api/src/Routes/CoursesRoutes.ts`
- `apps/api/src/Routes/StudyPlansRoutes.ts`
- `apps/api/src/Routes/ShareRoutes.ts`
- `apps/api/src/Middlewares/RateLimitMiddleware.ts`
- `apps/api/src/Middlewares/ParserMiddleware.ts`
- `apps/api/src/Controllers/Courses/CoursesController.ts`
- `apps/api/src/Controllers/StudyPlans/StudyPlansController.ts`
- `apps/api/src/Controllers/StudyPlans/StudyPlanCoursesController.ts`
- `apps/api/src/Controllers/Optimize/OptimizeController.ts`
- `apps/api/src/Controllers/ICal/ICalCreateController.ts`
- `apps/api/src/Controllers/Share/ShareCreateController.ts`
- `apps/api/src/Config/Config.ts`
- `docs/api/INTERNALS.md`
- `apps/api/AGENTS.md`

## Done when (show evidence for each)

- Every `z.array` / `z.string` in those schemas has `.max`.
- The new limiters are mounted only when the flag is on, and their Redis-error path calls `next()`.
- Locally with the flag on: request 61 in a minute from one IP gets 429; cached repeats are not counted.
- The web filter page still works with the flag on.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- Oversize array rejected.
- Cache hit not counted.
- Limiter fails open on Redis error.
- Flag off means no limiter.

## Checks to run

- `pnpm --filter @kreditozrouti/api run lint`
- `pnpm --filter @kreditozrouti/api run type-check`
- `pnpm --filter @kreditozrouti/api run build`
- `pnpm --filter @kreditozrouti/api run test`
- `pnpm boundaries`
- `pnpm format:check`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

`API_REQUEST_LIMITS_ENABLED`, default `false`. Schema caps and the body limit are always on.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `feat(api): bound request sizes and add opt-in per-IP limits on catalogue routes`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
