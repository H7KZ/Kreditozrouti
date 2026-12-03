# SEC-13: Security metrics and alerts

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-13", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `docs/architecture/MONITORING.md`
- `apps/api/AGENTS.md (metrics contract)`
- `docs/runbooks/security-incident.md`
- `deployment/monitoring/prometheus/tests/alerts.test.yml`

**Why this chunk exists:** Partner auth failures, `/commands` 401s, InSIS 403/429 and Redis memory produce no metric or alert today.

## Scope

- Counters `api_auth_failures_total{surface,reason}` (surfaces: partner, command) and `scraper_insis_responses_total{status_class}`.
- Gauges `redis_memory_used_bytes` and `redis_maxmemory_bytes`, polled by the api from `INFO memory` (about every 30 s).
- Prometheus alerts: Redis memory over 80 % for 10 min; auth-failure burst; InSIS 403/429 rate. Each carries a new `runbook_url` annotation pointing at `docs/runbooks/security-incident.md` or `docs/runbooks/troubleshooting.md`.
- Labels stay bounded: never an id, key, IP or path.

## Out of scope

- Renaming or relabelling contract metrics.
- Grafana dashboards (optional follow-up).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `apps/api/src/metrics.ts`
- `apps/api/src/Middlewares/PartnerAuthMiddleware.ts`
- `apps/api/src/Middlewares/CommandMiddleware.ts`
- `apps/scraper/src/metrics.ts`
- `apps/scraper/src/Services/InSISHTTPClientService.ts`
- `deployment/monitoring/prometheus/rules/alerts.yml`
- `docs/architecture/MONITORING.md`

## Done when (show evidence for each)

- Local `/metrics` lists the new series.
- `deployment/monitoring/validate.sh` passes.
- Every existing alert has promtool tests; ask the owner before merge whether they will add tests for the three new alerts.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- promtool unit tests for the three alerts.

## Checks to run

- `bash deployment/monitoring/validate.sh`
- `pnpm format:check`
- `pnpm --filter @kreditozrouti/api run type-check`
- `pnpm --filter @kreditozrouti/scraper run type-check`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None (observability).

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `feat(monitoring): alert on auth failures, InSIS blocks and Redis memory`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
