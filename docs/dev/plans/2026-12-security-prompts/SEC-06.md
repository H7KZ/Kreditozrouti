# SEC-06: SSE fan-out and stream cap

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-06", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `docs/api/INTERNALS.md`
- `apps/api/AGENTS.md`

**Why this chunk exists:** Each `GET /courses/:id/scrape/status` stream opens its own Redis subscriber (`createRedisSubscriber()` in `clients/redis.ts:17-18`, used at `CourseScraperController.ts:34`) for up to 5 minutes, with no limiter.

## Scope

- Reuse the process-wide subscriber that already `psubscribe`s `course:updated:*` (`clients/redisSubscriber.ts:28`) and fan out in process by course id.
- Remove listeners on close and on timeout.
- Per-IP concurrent-stream cap (about 3) behind the flag.
- Keep the 5-minute timeout and the SSE wire format unchanged.

## Out of scope

- Other routes; `apps/api/AGENTS.md` partner paragraph (SEC-12 edits it in parallel).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `apps/api/src/Controllers/Scraper/CourseScraperController.ts`
- `apps/api/src/clients/redis.ts`
- `apps/api/src/clients/redisSubscriber.ts`
- `apps/api/src/clients/index.ts`
- `apps/api/src/Utils/Sse.ts`
- `apps/api/src/Routes/CoursesRoutes.ts`
- `apps/api/src/Config/Config.ts`
- `docs/api/INTERNALS.md`

## Done when (show evidence for each)

- `grep -rn createRedisSubscriber apps/api/src/Controllers` is empty.
- Locally, Redis `CLIENT LIST` count is unchanged while 10 streams are open.
- The web scrape button still shows live status.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- Fan-out reaches every listener.
- Closing a stream removes its listener.
- Cap returns 429 when the flag is on.

## Checks to run

- `pnpm --filter @kreditozrouti/api run lint`
- `pnpm --filter @kreditozrouti/api run type-check`
- `pnpm --filter @kreditozrouti/api run build`
- `pnpm --filter @kreditozrouti/api run test`
- `pnpm boundaries`
- `pnpm format:check`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

`API_SSE_STREAM_CAP_ENABLED`, default `false`. The shared fan-out is always on.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `fix(api): share one Redis subscriber across scrape status streams`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
