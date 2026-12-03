# SEC-08: Client IP behind proxies

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-08", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `docs/api/INTERNALS.md`
- `docs/mcp/README.md`
- `docs/runbooks/secrets-and-config.md`
- `docs/adr/0006-repository-standard-and-ingress-modes.md`

**Why this chunk exists:** Both apps use `trust proxy 1` (`apps/api/src/app.ts`, `apps/mcp/src/app.ts:15`). Behind Cloudflare then Traefik, `req.ip` may be a Cloudflare edge address, so every per-IP limiter would bucket by edge. **Run order:** after SEC-09, SEC-10 and SEC-17c are committed (shared files). **Precondition:** the owner has reported (plan step O5) what `req.ip`, `X-Forwarded-For` and `CF-Connecting-IP` look like for one production request. If that report is missing, stop and ask.

## Scope

- Make the trusted-proxy setting configurable: `API_TRUST_PROXY` and `MCP_TRUST_PROXY`, default `1` (today's behaviour). Accept a hop count; if you also accept CIDR lists, document them.
- Pass the variables through both compose files.
- Document the production value derived from O5 in `docs/runbooks/secrets-and-config.md`.
- Do not read `CF-Connecting-IP` directly (spoofable when the origin is not Cloudflare-only, which is true on the shared host).

## Out of scope

- Limiter logic.
- Ingress or Traefik config.
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `apps/api/src/app.ts`
- `apps/api/src/Config/Config.ts`
- `apps/mcp/src/app.ts`
- `apps/mcp/src/Config/Config.ts`
- `deployment/production/docker-compose.production.yml`
- `deployment/development/docker-compose.development.yml`
- `docs/runbooks/secrets-and-config.md`
- `docs/api/INTERNALS.md`
- `docs/mcp/README.md`

## Done when (show evidence for each)

- Both apps read the env var with default `1`.
- Locally, with one simulated proxy hop, a client-supplied extra `X-Forwarded-For` entry does not become `req.ip`.
- Report: owner re-checks production after deploy (O5b).

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- Config parsing of the env var (number, invalid value falls back to `1`).

## Checks to run

- `pnpm --filter @kreditozrouti/api run lint`
- `pnpm --filter @kreditozrouti/api run type-check`
- `pnpm --filter @kreditozrouti/api run build`
- `pnpm --filter @kreditozrouti/api run test`
- `pnpm boundaries`
- `pnpm format:check`
- `pnpm --filter @kreditozrouti/mcp run type-check`
- `pnpm --filter @kreditozrouti/mcp run build`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

The env var itself; default unchanged.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `feat(api): make trusted proxy hops configurable in api and mcp`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
