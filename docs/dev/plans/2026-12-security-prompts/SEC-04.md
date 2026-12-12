# SEC-04: Share/iCal key collision and scrape key

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-04", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `apps/api/AGENTS.md`
- `docs/api/INTERNALS.md`
- `docs/runbooks/backups.md`

**Why this chunk exists:** rate-limiter-flexible builds keys as `${keyPrefix}:${key}`, so the share limiter stores `share:ip:<ip>` (`RateLimitMiddleware.ts:37,45`). `GET /share/ip:<ip>` reads that key and extends it to 180 days (`ShareGetController.ts:10,15`), locking the victim out of share creation. Same for iCal. The per-course scrape limiter keys on the raw `:id` (`RateLimitMiddleware.ts:76`), so `123` and `0123` are separate buckets.

## Scope

- Validate `:id` in `ShareGetController` and `ICalGetController` against the generated format (8-char base64url from `randomBytes(6)`; confirm in the create controllers) and answer 404 before any Redis call.
- Move every limiter `keyPrefix` in `RateLimitMiddleware.ts` into an `rl:` namespace (`rl:share:ip`, `rl:ical:ip`, ...).
- Key the per-course scrape limiter on the parsed integer id.
- Note in `docs/runbooks/backups.md` that the backup drill's durable-key count drops once, because limiter keys no longer match `share:*` / `ical:*`.

## Out of scope

- Renaming the `share:` / `ical:` data keys (the backup restore allowlist depends on them, `deployment/backup/components.sh:51,67`).
- New limiters or schema caps (SEC-05).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `apps/api/src/Controllers/Share/ShareGetController.ts`
- `apps/api/src/Controllers/ICal/ICalGetController.ts`
- `apps/api/src/Middlewares/RateLimitMiddleware.ts`
- `docs/api/INTERNALS.md`
- `docs/runbooks/backups.md`

## Done when (show evidence for each)

- Every `keyPrefix` starts with `rl:`.
- Both GET controllers return 404 before `redis.get` on a malformed id.
- Data key strings are unchanged.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- Malformed id returns 404 with no Redis call.
- `123` and `0123` share one scrape bucket.

## Checks to run

- `pnpm --filter @kreditozrouti/api run lint`
- `pnpm --filter @kreditozrouti/api run type-check`
- `pnpm --filter @kreditozrouti/api run build`
- `pnpm --filter @kreditozrouti/api run test`
- `pnpm boundaries`
- `pnpm format:check`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None (fix). Say in the commit body that limiter counters reset once.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `fix(api): stop share and ical lookups from touching rate-limit keys`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
