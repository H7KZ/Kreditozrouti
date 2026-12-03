# SEC-07: API hygiene and dead secrets

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-07", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `apps/api/AGENTS.md`
- `docs/api/INTERNALS.md`
- `docs/runbooks/secrets-and-config.md`
- `deployment/AGENTS.md`

**Why this chunk exists:** Non-`ApiError` 500s echo `err.message` (`ErrorHandler.ts:24`). `express-session` with `sameSite:'none'` is configured but never read (`app.ts:52-74`). Gmail credentials are injected into production api though `EmailService` has no callers (`docker-compose.production.yml:54-55`). helmet is mounted after `/assets` (`app.ts:35,46`). ICS escaping skips `\r` (`ICalService.ts:22-23`).

## Scope

- `ErrorHandler.ts`: for non-`ApiError`, log the real error and return a generic message plus the request id.
- Remove the `express-session` block and `connect-redis` from api; remove `connect-redis` from `apps/scraper/package.json` and the pnpm catalog if nothing else uses it; remove unused `ParserRaw` / `ParserURLEncoded` (keep `ParserJSONMiddleware`).
- **Keep `app.set('trust proxy', 1)`**: it sits inside the session block today (`app.ts:63-72`); move it out before deleting the block.
- Drop `API_SESSION_SECRET` from `Config.ts`, `deployment/render-env.sh` and both compose files. Do not edit `.github/workflows/_deploy.yml`; report that the owner deletes the secret.
- Stop injecting `GOOGLE_USER` / `GOOGLE_APP_PASSWORD` into production api (compose and `render-env.sh:63-70`). Keep `EmailService` code.
- Mount `helmet()` before the `/assets` static route.
- ICS `escapeText`: turn `\r\n?` into `\n` before escaping and strip other control characters.

## Out of scope

- `trust proxy` value changes (SEC-08).
- Limiters (SEC-05).
- Workflows.
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `apps/api/src/app.ts`
- `apps/api/src/Handlers/ErrorHandler.ts`
- `apps/api/src/Middlewares/ParserMiddleware.ts`
- `apps/api/src/Config/Config.ts`
- `apps/api/src/Services/ICalService.ts`
- `apps/api/package.json`
- `apps/scraper/package.json`
- `pnpm-workspace.yaml (catalog entry only)`
- `pnpm-lock.yaml`
- `deployment/render-env.sh`
- `deployment/production/docker-compose.production.yml`
- `deployment/development/docker-compose.development.yml`
- `docs/api/INTERNALS.md`
- `docs/runbooks/secrets-and-config.md`

## Done when (show evidence for each)

- `grep -rn "express-session\|connect-redis\|req.session" apps packages` is empty.
- `grep -n "trust proxy" apps/api/src/app.ts` is non-empty.
- `grep -rn "API_SESSION_SECRET\|GOOGLE_APP_PASSWORD" deployment/production` is empty.
- The non-`ApiError` path never puts `err.message` in the response body.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- ErrorHandler hides the message.
- `escapeText` for `\r`, `\r\n` and control characters.

## Checks to run

- `pnpm --filter @kreditozrouti/api run lint`
- `pnpm --filter @kreditozrouti/api run type-check`
- `pnpm --filter @kreditozrouti/api run build`
- `pnpm --filter @kreditozrouti/api run test`
- `pnpm boundaries`
- `pnpm format:check`
- `pnpm --filter @kreditozrouti/scraper run build`
- `pnpm install --frozen-lockfile`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `refactor(api): remove dead session and unused secrets, hide internal errors`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
