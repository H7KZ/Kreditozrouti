# SEC-17b: Unprivileged, read-only web container

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-17b", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `apps/web/AGENTS.md`
- `docs/architecture/CONTAINERS.md`
- `deployment/AGENTS.md`

**Why this chunk exists:** The web container runs the nginx master as root and has no `cap_drop`, `no-new-privileges` or `read_only`. `apps/web/docker-entrypoint.sh` rewrites built files under `/usr/share/nginx/html` with `sed -i` at start, so `read_only` needs that injection moved first.

## Scope

- Switch to an unprivileged nginx base on port 8080 (`nginx.conf:4` already uses `${PORT}`; set `ENV PORT=8080`).
- Move runtime config injection to a writable location (for example a generated `config.js` on tmpfs that `index.html` loads) so the html dir can stay read-only.
- tmpfs for `/var/cache/nginx`, the pid dir and `/etc/nginx/conf.d`.
- Update the web healthcheck and the Traefik service port label in both compose files; add `no-new-privileges` and `cap_drop: [ALL]`; `read_only: true`.
- Keep the CSP from SEC-14 valid (add the new script to its hashes or serve it as a same-origin file).

## Out of scope

- Digest pinning (SEC-16).
- Node services (SEC-17c).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `apps/web/Dockerfile`
- `apps/web/docker-entrypoint.sh`
- `apps/web/index.html or a runtime-config module`
- `apps/web/nginx.conf (only if needed)`
- `deployment/production/docker-compose.production.yml (web service)`
- `deployment/development/docker-compose.development.yml (web service)`
- `docs/architecture/CONTAINERS.md`
- `apps/web/AGENTS.md`

## Done when (show evidence for each)

- Locally, `docker run --read-only` with the tmpfs mounts serves the app with the right runtime config.
- Compose config valid for both envs.
- Report: owner deploys to development first (O12).

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- None (container).

## Checks to run

- `pnpm --filter @kreditozrouti/web run lint`
- `pnpm --filter @kreditozrouti/web run type-check`
- `pnpm --filter @kreditozrouti/web run build`
- `docker build -f apps/web/Dockerfile -t kz-web-sec .`
- `pnpm format:check`
- `the two compose config checks`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None; staged rollout by the owner.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `fix(web): run nginx unprivileged on a read-only filesystem`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
