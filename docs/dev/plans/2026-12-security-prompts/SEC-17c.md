# SEC-17c: Node service container hardening

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-17c", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `deployment/AGENTS.md`
- `docs/architecture/CONTAINERS.md`

**Why this chunk exists:** api, scraper and mcp run without `no-new-privileges`, `cap_drop` or `read_only` (`docker-compose.production.yml`). The review found no runtime writes outside test helpers.

## Scope

- Confirm by grep that api, scraper and mcp write nothing at runtime outside `/tmp`.
- Add `security_opt: [no-new-privileges:true]`, `cap_drop: [ALL]`, `read_only: true` and `tmpfs: [/tmp]` to api, scraper and mcp in both compose files.

## Out of scope

- web, redis, mysql, monitoring services.
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `deployment/production/docker-compose.production.yml`
- `deployment/development/docker-compose.development.yml`
- `docs/architecture/CONTAINERS.md`
- `deployment/AGENTS.md`

## Done when (show evidence for each)

- Compose config valid for both envs.
- Grep evidence for no runtime writes is in the report.
- Report: owner deploys to development first and checks health (O12).

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- None (config).

## Checks to run

- `docker compose -f deployment/production/docker-compose.production.yml config --quiet (supply placeholder env as the file requires)`
- `docker compose -f deployment/development/docker-compose.development.yml config --quiet`
- `pnpm format:check`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None; staged rollout by the owner.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `fix(deploy): drop capabilities and make node services read-only`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
