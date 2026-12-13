# SEC-09: Log redaction

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-09", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `docs/api/INTERNALS.md (wide-event logging)`
- `apps/api/AGENTS.md`

**Why this chunk exists:** No pino `redact` config (`packages/logger/src/logger.ts`). `/courses` request bodies are logged (`CoursesController.ts:72`). Raw client IPs are stored 24 h in `metrics:errors:recent` (`LoggerMiddleware.ts:52-64`).

## Scope

- pino `redact` for `authorization`, cookie, API-key and token paths.
- Drop the full request-body log at `CoursesController.ts:72`, or reduce it to sizes.
- Store a truncated hash instead of the raw IP in `metrics:errors:recent`.

## Out of scope

- `apps/web` (must never import the node logger).
- `apps/api/AGENTS.md` partner paragraph.
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `packages/logger/src/logger.ts`
- `apps/api/src/Middlewares/LoggerMiddleware.ts`
- `apps/api/src/Controllers/Courses/CoursesController.ts`
- `docs/api/INTERNALS.md`

## Done when (show evidence for each)

- The logger config lists the redact paths.
- `LoggerMiddleware` stores no raw IP.
- `CoursesController.ts` no longer logs the full body.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- Logger redacts configured paths.

## Checks to run

- `pnpm --filter @kreditozrouti/api run lint`
- `pnpm --filter @kreditozrouti/api run type-check`
- `pnpm --filter @kreditozrouti/api run build`
- `pnpm --filter @kreditozrouti/api run test`
- `pnpm boundaries`
- `pnpm format:check`
- `pnpm --filter @kreditozrouti/logger run build`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `fix(logger): redact credentials and stop storing raw client IPs`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
