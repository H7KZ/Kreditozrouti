# SEC-18: Monitoring exposure

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-18", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `docs/architecture/MONITORING.md`
- `deployment/AGENTS.md`

**Why this chunk exists:** Alloy's UI listens on `0.0.0.0:12345` on `public-network` with `docker.sock` and `/` mounted (`deployment/monitoring/docker-compose.monitoring.yml:118-135`). The `/stats` route on the main domains forwards the whole Umami app (`:278-302`). Prometheus scrapes `alloy:12345` (`prometheus/prometheus.yml:44`), so a loopback-only UI would break self-metrics.

## Scope

- Split Faro ingestion into its own small Alloy service that is the only Alloy on `public-network`; the main Alloy (socket and host mounts) leaves `public-network` and Prometheus keeps scraping it on the monitoring network.
- Narrow the `/stats` Traefik rule on the main domains to Umami's tracker script and collect endpoint.
- Keep per-repo Alloy project allowlists and redaction intact.

## Out of scope

- Grafana and `umami.<domain>` admin gating (owner step O10, Cloudflare Access).
- Prometheus or Loki alert rules (SEC-13).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `deployment/monitoring/docker-compose.monitoring.yml`
- `deployment/monitoring/alloy/*`
- `deployment/monitoring/prometheus/prometheus.yml (only if targets change)`
- `docs/architecture/MONITORING.md`

## Done when (show evidence for each)

- `validate.sh` passes.
- `docker compose config` shows only the Faro Alloy on `public-network`.
- The `/stats` router rule lists only tracker paths.
- Report: owner checks production (O17).

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- None (config).

## Checks to run

- `bash deployment/monitoring/validate.sh`
- `pnpm format:check`
- `docker compose -f deployment/monitoring/docker-compose.monitoring.yml config --quiet`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None (operator-facing).

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `fix(monitoring): keep the socket-mounting Alloy and Umami dashboard off the public routes`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
