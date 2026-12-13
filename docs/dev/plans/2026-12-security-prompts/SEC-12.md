# SEC-12: Partner auth path

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-12", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `docs/api/PUBLIC_API.md`
- `docs/adr/0003-partner-api-rate-limit-fails-open.md`
- `docs/adr/0004-public-api-is-partner-only-behind-hard-gates.md`
- `docs/adr/0005-browser-origins-are-bound-per-api-key.md`
- `apps/api/AGENTS.md`

**Why this chunk exists:** Each random well-formed `/v1` key costs a MySQL lookup, and the auth cache clears completely at capacity (`PartnerAuthService.ts:78`). There is no per-IP limit on failed authentication and no key rotation command.

## Scope

- A per-IP limiter consumed only on failed `/v1` authentication, never for valid keys; key prefix `rl:partner-auth:ip`; fail open through `Services/Partner/redisGuard.ts` (ADR 0003).
- Replace the clear-all eviction with LRU (drop the oldest entry).
- `partnerKeys.ts rotate <key-id>`: create a key with the same scopes and origins, print it once, and print the revoke command for the old key (or revoke after an optional `--grace`).

## Out of scope

- Quota semantics, scopes, origins, `VisibilityService`.
- Metrics (SEC-13).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `apps/api/src/Services/Partner/PartnerAuthService.ts`
- `apps/api/src/Middlewares/PartnerAuthMiddleware.ts`
- `apps/api/src/Scripts/partnerKeys.ts`
- `docs/api/PUBLIC_API.md`
- `apps/api/AGENTS.md (partner paragraph only)`

## Done when (show evidence for each)

- The limiter is consumed only on the failure path (code path visible).
- Eviction removes one entry at a time.
- `rotate` is documented in `PUBLIC_API.md`.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- Valid key never limited.
- LRU eviction order.
- Rotate copies scopes and origins.

## Checks to run

- `pnpm --filter @kreditozrouti/api run lint`
- `pnpm --filter @kreditozrouti/api run type-check`
- `pnpm --filter @kreditozrouti/api run build`
- `pnpm --filter @kreditozrouti/api run test`
- `pnpm boundaries`
- `pnpm format:check`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None (affects only invalid keys and an operator CLI).

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `feat(api): throttle failed partner auth and add key rotation`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
