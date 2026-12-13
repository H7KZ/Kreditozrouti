# SEC-17a: Redis password off argv (with backups)

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-17a", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `deployment/AGENTS.md`
- `docs/runbooks/backups.md`
- `docs/runbooks/secrets-and-config.md`

**Why this chunk exists:** The Redis password is on the container command line and in the healthcheck `-a` (`docker-compose.production.yml:455-469`), visible in `docker inspect`. `deployment/backup/components.sh:55` currently reads the password from `--requirepass`, so moving it must update backups in the same change.

## Scope

- Move the password into a config file or env-based auth; use `REDISCLI_AUTH` in the healthcheck.
- Update `deployment/backup/components.sh` to obtain the password from the new location.
- Keep the `share:*` / `ical:*` restore allowlist unchanged.

## Out of scope

- Other services.
- Redis image or data layout (data image changes need explicit migration).
- Vendored toolkit files.
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `deployment/production/docker-compose.production.yml (redis service)`
- `deployment/development/docker-compose.development.yml (redis service)`
- `deployment/backup/components.sh`
- `docs/runbooks/backups.md`
- `docs/runbooks/secrets-and-config.md`

## Done when (show evidence for each)

- Compose config valid for both envs.
- `docker inspect` of a local Redis shows no password in `Args`.
- A local `produce_redis` dry run succeeds, or report that the owner must run the backup drill on development.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- None (config).

## Checks to run

- `docker compose -f deployment/production/docker-compose.production.yml config --quiet (supply placeholder env as the file requires)`
- `docker compose -f deployment/development/docker-compose.development.yml config --quiet`
- `pnpm format:check`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None. Owner deploys to development first (O12).

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `fix(deploy): keep the Redis password off the command line`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
