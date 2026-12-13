# Security plan (2026-12)

**Status:** planned, not started. Drafted and reviewed 2026-12-02 from the [security brainstorm](../research/2026-12-security-brainstorm.md). Chunk prompts: [2026-12-security-prompts/](2026-12-security-prompts/README.md).

## Goal

Close the confirmed gaps that let anonymous traffic or untrusted code reach production secrets, exhaust shared state, or go unnoticed, and give the owner a written incident path. Target: OWASP ASVS 5.0 Level 2 for the areas touched.

## Non-goals

- No new features, accounts or logins. No change to partner API semantics (ADR 0003-0005 stay).
- No MCP spec migration to 2026-07-28 and no Client ID Metadata Documents (see brainstorm, rejected).
- No HSTS preload, no Redis split, no Toolkit changes (vendored; upstream only).
- No renaming of the `share:*` and `ical:*` data keys: the backup restore allowlist depends on them (`deployment/backup/components.sh:51,67`).
- No legal advice; privacy and breach wording is the owner's to approve.

## Rules for every chunk

- Read root `AGENTS.md` and the area `AGENTS.md` first. State the files you expect to touch; stop and ask if scope grows.
- **Tests:** agents do not write tests (root `AGENTS.md` overrides the planning template). Each chunk lists proposed tests; the agent reports them and the owner decides.
- **Flags:** new user-facing behaviour ships off by default behind an env var with the area prefix (`API_*`, `MCP_*`, none for scraper). Bug fixes that restore intended behaviour are not flagged.
- Workflow checks: `actionlint` is not installed locally; use `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`.
- Run the Doc-Review and AGENTS.md Update rules. Conventional commits, one commit per chunk, ending with the attribution line the session gives. Do not push or merge.

## Chunks

Ordered by value ÷ effort with dependencies respected.

| Id      | Title                                            | Size | Depends on                             | Lane               | Gate                                          | Status |
| ------- | ------------------------------------------------ | ---- | -------------------------------------- | ------------------ | --------------------------------------------- | ------ |
| SEC-01  | Fix invalid `deploy.yml`                         | S    | –                                      | CI                 | actionlint clean                              | todo   |
| SEC-02  | ADR 0007: CI runner trust tiers                  | S    | –                                      | docs-adr           | Owner accepts ADR                             | todo   |
| SEC-03  | Runner trust tiers in workflows                  | S-M  | SEC-01, SEC-02 (backup-drill part: O2) | CI                 | actionlint clean                              | todo   |
| SEC-04  | Share/iCal key collision and scrape key          | S    | –                                      | api                | api type-check, lint, build                   | todo   |
| SEC-05  | API request bounds                               | M    | SEC-07                                 | api                | api checks; web filters still work            | todo   |
| SEC-06  | SSE fan-out and stream cap                       | M    | SEC-05                                 | api                | api checks; scrape status still live          | todo   |
| SEC-07  | API hygiene and dead secrets                     | S    | SEC-04, SEC-10                         | api, compose       | api + scraper checks; `trust proxy` still set | todo   |
| SEC-08  | Client IP behind proxies                         | S    | SEC-09, SEC-10, SEC-17c, O5            | api, mcp, compose  | api + mcp checks                              | todo   |
| SEC-09  | Log redaction                                    | S    | SEC-06                                 | api                | api + logger checks                           | todo   |
| SEC-10  | MCP OAuth and output hardening                   | S-M  | –                                      | mcp                | mcp type-check, lint, build                   | todo   |
| SEC-11  | Scraper egress bounds                            | S    | –                                      | scraper            | scraper checks and tests                      | todo   |
| SEC-12  | Partner auth path                                | M    | SEC-05                                 | api-partner        | api checks                                    | todo   |
| SEC-13  | Security metrics and alerts                      | M    | SEC-11, SEC-12, SEC-18, SEC-19         | monitoring         | api + scraper checks; `validate.sh`           | todo   |
| SEC-14  | Web headers and CSP Report-Only                  | M    | O6                                     | web-image          | web image builds; `curl -I` shows headers     | todo   |
| SEC-15  | CI scanning and pnpm release age                 | S    | SEC-03                                 | CI                 | actionlint; frozen install works              | todo   |
| SEC-16  | Provenance upgrade, SBOM, pinned base images     | M    | SEC-15, SEC-17b                        | CI, web-image      | actionlint; images build                      | todo   |
| SEC-17a | Redis password off argv (with backups)           | S    | SEC-07, compose lane                   | compose            | compose config valid; backup dry run          | todo   |
| SEC-17b | Unprivileged, read-only web container            | M    | SEC-14, SEC-17a                        | web-image, compose | web image runs read-only locally              | todo   |
| SEC-17c | Node service container hardening                 | S    | SEC-17b                                | compose            | compose config valid; dev deploy healthy      | todo   |
| SEC-18  | Monitoring exposure                              | M    | –                                      | monitoring         | `validate.sh`; compose config                 | todo   |
| SEC-19  | Security policy, incident runbook, privacy fixes | S    | –                                      | docs               | `prettier --check`; links resolve             | todo   |

**Lanes (serial inside a lane) and the shared files behind them:**

- **CI:** SEC-01 → SEC-03 → SEC-15 → SEC-16 (`.github/workflows/*`).
- **api:** SEC-04 → SEC-07 → SEC-05 → SEC-06 → SEC-09 → SEC-08 (`Config.ts`, `RateLimitMiddleware.ts`, `CoursesRoutes.ts`, `CoursesController.ts`, `docs/api/INTERNALS.md`).
- **api-partner:** SEC-12 after SEC-05 (shares `apps/api/AGENTS.md`); runs in parallel with SEC-06 and SEC-09, which must not edit `apps/api/AGENTS.md`'s partner paragraph or partner files.
- **compose:** SEC-07 → SEC-17a → SEC-17b → SEC-17c → SEC-08 (compose files, `deployment/render-env.sh`, `docs/runbooks/secrets-and-config.md`). SEC-08 is last in both the api and compose lanes because it edits api `Config.ts`, `docs/api/INTERNALS.md` and both compose files; it is also gated on O5.
- **lockfile:** SEC-10 → SEC-07 (both change `pnpm-lock.yaml`).
- **web-image:** SEC-14 → SEC-17b → SEC-16 (`apps/web/Dockerfile`; unprivileged base before digest pinning).
- **monitoring:** SEC-18 → SEC-13 (`docs/architecture/MONITORING.md`, monitoring files). SEC-13 also waits for SEC-11 (`InSISHTTPClientService.ts`), SEC-12 (`PartnerAuthMiddleware.ts`) and SEC-19 (runbook it links).
- **mcp:** SEC-10 → SEC-08 (`apps/mcp/src/app.ts`, `Config.ts`).

**Parallel waves** (a chunk starts when its dependencies are done):

1. SEC-01, SEC-02, SEC-04, SEC-10, SEC-11, SEC-14 (after O6), SEC-18, SEC-19
2. SEC-03, SEC-07
3. SEC-05, SEC-15
4. SEC-06, SEC-12, SEC-17a
5. SEC-09, SEC-13, SEC-17b
6. SEC-16, SEC-17c
7. SEC-08 (after O5)

## Chunk details

### SEC-01 Fix invalid `deploy.yml`

- **Why:** `deploy.yml:237-238` declares `runs-on` twice in the `release` job. Every Deploy run on `develop` since `b7f61310` failed in 0 s (runs 45261994470, 45659547218). Merging `develop` → `main` would break production deploys.
- **Scope:** keep one `runs-on` for `release` (the runner-picker output, matching the other jobs) and add `timeout-minutes`, which the repository standard requires.
- **Files:** `.github/workflows/deploy.yml`.
- **Done:** actionlint reports no error for `deploy.yml`; the `release` job has exactly one `runs-on` and a `timeout-minutes`. Owner confirms the next `develop` Deploy run starts jobs.
- **Tests to propose:** none.
- **Flag:** none (fix).

### SEC-02 ADR 0007: CI runner trust tiers

- **Why:** the self-hosted runner executes PR code and Dependabot updates, and later holds the SSH deploy key and the backup age identity, on a public repository.
- **Scope:** write `docs/adr/0007-ci-runner-trust-tiers.md`: untrusted tier (pull requests, Dependabot, anything running code from an unmerged ref) always on GitHub-hosted; trusted tier (push to `develop`/`main`, `workflow_dispatch`, schedules) may use self-hosted with hosted fallback; the backup drill never runs on the production host; runner should be ephemeral and must not share a host user with deploy secrets. Record the D1 options. Link it from `docs/README.md` Records.
- **Files:** `docs/adr/0007-ci-runner-trust-tiers.md`, `docs/README.md`.
- **Done:** ADR has Context, Decision, Consequences and cites the GitHub hardening guide; `docs/README.md` lists it.
- **Flag:** none.

### SEC-03 Runner trust tiers in workflows

- **Scope:** apply ADR 0007. `_verify.yml` picks self-hosted only when `github.event_name != 'pull_request'`; `dependabot-auto-merge.yml` never uses self-hosted; add `persist-credentials: false` to every `actions/checkout` that is not followed by a `git push` in the same job; fix the comment at `_build.yml:11-13`; document the runner (labels, tier, where it may run) in `docs/runbooks/deploy-and-release.md`. The `backup-verify.yml` change waits for owner step O2; if O2 is not answered, leave it and say so.
- **Files:** `.github/workflows/*.yml`, `docs/runbooks/deploy-and-release.md`, `deployment/AGENTS.md` if an invariant changes.
- **Done:** actionlint clean; `_verify.yml` runner selection has the event guard; every checkout without a later push has `persist-credentials: false`; owner sees the next PR run on `ubuntu-*`.
- **Flag:** none (CI policy).

### SEC-04 Share/iCal key collision and scrape key

- **Why:** rate-limiter-flexible builds keys as `${keyPrefix}:${key}`, so the share limiter stores `share:ip:<ip>`. `GET /share/ip:<ip>` reads it and extends it to 180 days (`ShareGetController.ts:10,15`, `RateLimitMiddleware.ts:37,45`), locking the victim out of share creation. Same for iCal. The scrape limiter keys on the raw id (`RateLimitMiddleware.ts:76`).
- **Scope:** validate `:id` on share and iCal GET against the generated format (8-char base64url from `randomBytes(6)`) and answer 404 before any Redis call; move every limiter `keyPrefix` into an `rl:` namespace; key the per-course scrape limiter on the parsed integer id. Do not rename the `share:` / `ical:` data keys.
- **Files:** `apps/api/src/Controllers/Share/ShareGetController.ts`, `apps/api/src/Controllers/ICal/ICalGetController.ts`, `apps/api/src/Middlewares/RateLimitMiddleware.ts`, `docs/api/INTERNALS.md`, `docs/runbooks/backups.md` (note that the drill's durable-key count drops once, because limiter keys no longer match `share:*`/`ical:*`).
- **Done:** every `keyPrefix` starts with `rl:`; the GET controllers return before `redis.get` on a malformed id; data key strings unchanged (`grep -n "share:\${\|ical:\${"`).
- **Tests to propose:** malformed id → 404 and no Redis call; `123` and `0123` share one scrape bucket.
- **Flag:** none (fix). Commit body notes that limiter counters reset once.

### SEC-05 API request bounds

- **Why:** cache-busting `POST /courses` and large share/iCal bodies can fill Redis (`noeviction`, 256 MB), which stops BullMQ and turns the fail-closed limiters into 429s.
- **Scope:**
    - per-IP limiters on `/courses` and `/study_plans`, placed after the cache so hits are free, and **fail open** (logged), because the cache already tolerates Redis errors (`CacheMiddleware.ts:30-38`) and a fail-closed limiter would turn a full Redis into a main-page outage;
    - a per-IP limiter on share GET (browsers open these). **No per-IP limiter on iCal GET:** calendar providers fetch subscriptions from shared datacenter IPs;
    - `.max()` on every array and free-text string in the internal zod schemas (`CoursesController`, `StudyPlansController`, `StudyPlanCoursesController`, `OptimizeController`, `ICalCreateController`, `ShareCreateController`), sized from what `apps/web` sends, with headroom;
    - about 32 kB JSON body limit on the share and iCal create routes.
- **Files:** `apps/api/src/Routes/{Courses,StudyPlans,Share}Routes.ts`, `apps/api/src/Middlewares/RateLimitMiddleware.ts`, `apps/api/src/Middlewares/ParserMiddleware.ts`, the six controllers, `apps/api/src/Config/Config.ts`, `docs/api/INTERNALS.md`, `apps/api/AGENTS.md`.
- **Done:** every `z.array` / `z.string` in those schemas has `.max`; the new limiters are only mounted when the flag is on and their error path calls `next()`; with the flag on locally, request 61 in a minute from one IP gets 429 while cached repeats do not count; the web filter page works with the flag on.
- **Tests to propose:** oversize array rejected; cache hit not counted; limiter fails open on Redis error; flag off = no limiter.
- **Flag:** `API_REQUEST_LIMITS_ENABLED`, default `false`. Schema caps and body limit are always on.

### SEC-06 SSE fan-out and stream cap

- **Why:** each scrape-status stream opens its own Redis subscriber (`createRedisSubscriber()` in `clients/redis.ts:17-18`, used by `CourseScraperController.ts:34`) for up to 5 minutes.
- **Scope:** reuse the process-wide subscriber that already `psubscribe`s `course:updated:*` (`clients/redisSubscriber.ts:28`) and fan out in process by course id; per-IP concurrent-stream cap (about 3) behind the flag; keep the 5-minute timeout and the SSE wire format.
- **Files:** `apps/api/src/Controllers/Scraper/CourseScraperController.ts`, `apps/api/src/clients/redis.ts`, `apps/api/src/clients/redisSubscriber.ts`, `apps/api/src/clients/index.ts`, `apps/api/src/Utils/Sse.ts`, `apps/api/src/Routes/CoursesRoutes.ts`, `apps/api/src/Config/Config.ts`, `docs/api/INTERNALS.md`.
- **Done:** `grep -rn createRedisSubscriber apps/api/src/Controllers` is empty; listeners are removed on close and timeout (code path visible); local check: Redis `CLIENT LIST` count unchanged while 10 streams are open; web scrape button still shows live status.
- **Tests to propose:** fan-out reaches every listener; closing removes the listener; cap returns 429.
- **Flag:** `API_SSE_STREAM_CAP_ENABLED`, default `false` (fan-out is always on).

### SEC-07 API hygiene and dead secrets

- **Scope:**
    - `ErrorHandler.ts` returns a generic message plus request id for non-`ApiError` and logs the real one;
    - remove the unused `express-session` block and `connect-redis` from api, and `connect-redis` from scraper and the pnpm catalog if nothing else uses it; remove unused `ParserRaw` / `ParserURLEncoded` (keep `ParserJSONMiddleware`); **keep `app.set('trust proxy', 1)`**, which currently sits inside the session block (`app.ts:63-72`), by moving it out;
    - drop `API_SESSION_SECRET` from `Config.ts`, `render-env.sh` and both compose files; leave `_deploy.yml` alone (an unused env var is harmless; the owner deletes the secret);
    - stop injecting `GOOGLE_USER` / `GOOGLE_APP_PASSWORD` into production api (`docker-compose.production.yml:54-55`, `render-env.sh:63-70`); keep `EmailService` code (D7);
    - mount `helmet()` before the `/assets` static route;
    - ICS `escapeText` turns `\r\n?` into `\n` and strips other control characters.
- **Files:** `apps/api/src/app.ts`, `apps/api/src/Handlers/ErrorHandler.ts`, `apps/api/src/Middlewares/ParserMiddleware.ts`, `apps/api/src/Config/Config.ts`, `apps/api/src/Services/ICalService.ts`, `apps/api/package.json`, `apps/scraper/package.json`, `pnpm-workspace.yaml` (catalog entry), `pnpm-lock.yaml`, `deployment/render-env.sh`, `deployment/production/docker-compose.production.yml`, `deployment/development/docker-compose.development.yml`, `docs/api/INTERNALS.md`, `docs/runbooks/secrets-and-config.md`.
- **Done:** `grep -rn "express-session\|connect-redis\|req.session" apps packages` empty; `grep -n "trust proxy" apps/api/src/app.ts` non-empty; `grep -n "API_SESSION_SECRET\|GOOGLE_APP_PASSWORD" deployment/production` empty; ErrorHandler non-ApiError path never puts `err.message` in the body.
- **Tests to propose:** ErrorHandler hides message; `escapeText` for `\r`, `\r\n`, control characters.
- **Flag:** none.

### SEC-08 Client IP behind proxies

- **Gate:** owner step O5 reports what `req.ip` is in production today.
- **Scope:** make the trusted-proxy setting configurable (`API_TRUST_PROXY`, `MCP_TRUST_PROXY`, default today's `1`), pass it through compose, and document the production value from O5 so `req.ip` is the end-user IP. Do not read `CF-Connecting-IP` directly (D5).
- **Files:** `apps/api/src/app.ts`, `apps/api/src/Config/Config.ts`, `apps/mcp/src/app.ts`, `apps/mcp/src/Config/Config.ts`, both compose files (env lines only), `docs/runbooks/secrets-and-config.md`, `docs/api/INTERNALS.md`, `docs/mcp/README.md`.
- **Done:** both apps read the env var with default `1`; locally, with the value set to `1` and one fake proxy hop, a client-supplied extra `X-Forwarded-For` entry does not become `req.ip`. Production confirmation is owner step O5b.
- **Flag:** the env var itself; default unchanged.

### SEC-09 Log redaction

- **Scope:** pino `redact` for `authorization`, cookie, API-key and token paths; drop or shrink the request-body log at `CoursesController.ts:72`; store a truncated hash instead of the raw IP in `metrics:errors:recent` (`LoggerMiddleware.ts:52-64`).
- **Files:** `packages/logger/src/logger.ts`, `apps/api/src/Middlewares/LoggerMiddleware.ts`, `apps/api/src/Controllers/Courses/CoursesController.ts`, `docs/api/INTERNALS.md`.
- **Done:** `redact` config lists the paths; `LoggerMiddleware` stores no raw IP; `CoursesController.ts` no longer logs the full body.
- **Tests to propose:** logger redacts configured paths.
- **Flag:** none.

### SEC-10 MCP OAuth and output hardening

- **Scope:** cap DCR payloads (at most 10 `redirect_uris`, 512 chars each, `client_name` 100 chars; 400 on excess); RFC 9207 `iss` on authorization responses and `authorization_response_iss_parameter_supported: true` in AS metadata; confirm `code_challenge_methods_supported: ["S256"]` and a pinned `alg`; require `client_id` at the token endpoint behind the flag; add `helmet` and turn `x-powered-by` off; tool and resource handlers return generic error text (`CourseTools.ts:48,71`, `OptimizerTools.ts:55`, `TimetableTools.ts:97`), and tool descriptions say course text is data from InSIS, not instructions.
- **Files:** `apps/mcp/src/OAuth/*.ts`, `apps/mcp/src/app.ts`, `apps/mcp/src/Config/Config.ts`, `apps/mcp/src/Tools/*.ts`, `apps/mcp/src/Resources/*.ts`, `apps/mcp/package.json`, `pnpm-lock.yaml`, `docs/mcp/README.md`, `apps/mcp/AGENTS.md`.
- **Done:** DCR schema has the caps; authorize redirect builds `iss`; metadata contains both fields; `grep -rn "err.message\|error.message" apps/mcp/src/Tools apps/mcp/src/Resources` shows no value returned to clients; client smoke test is owner step O11.
- **Tests to propose:** DCR caps; `iss` present; token exchange without `client_id` rejected when the flag is on.
- **Flag:** `MCP_REQUIRE_CLIENT_ID`, default `false`.

### SEC-11 Scraper egress bounds

- **Scope:** axios `timeout` (about 30 s, configurable), `maxContentLength`, `maxRedirects` (about 3); follow absolute links only when their host is the InSIS host from `apps/scraper/src/Config/Config.ts` (log and skip others) in `HTMLUtils.normalizeUrl` and `ExtractInSISCatalogService`; optional `User-Agent` override env var with today's value as default (D8). Command URL validation in the api is cut (token-gated; the scraper allowlist covers it).
- **Files:** `apps/scraper/src/Services/InSISHTTPClientService.ts`, `apps/scraper/src/Utils/HTMLUtils.ts`, `apps/scraper/src/Utils/HTTPUtils.ts`, `apps/scraper/src/Services/ExtractInSISCatalogService.ts`, `apps/scraper/src/Config/Config.ts`, `docs/scraper/INTERNALS.md`, `apps/scraper/AGENTS.md`.
- **Done:** the client sets all three limits; non-InSIS absolute links are skipped with a log line; `pnpm --filter @kreditozrouti/scraper test` still passes on the existing fixtures.
- **Tests to propose:** host allowlist cases (subdomain, IP literal, scheme); timeout surfaces as a retryable job error.
- **Flag:** none (not user-facing); UA override defaults to the current value.

### SEC-12 Partner auth path

- **Scope:** per-IP limiter that counts only failed `/v1` authentications, never valid keys, with an explicit `rl:partner-auth:ip` prefix and fail-open through `Services/Partner/redisGuard.ts` (ADR 0003); LRU eviction instead of the clear-all at `PartnerAuthService.ts:78`; `partnerKeys.ts rotate <key-id>` creates a key with the same scopes and origins and prints the revoke command (or revokes after `--grace`).
- **Files:** `apps/api/src/Services/Partner/PartnerAuthService.ts`, `apps/api/src/Middlewares/PartnerAuthMiddleware.ts`, `apps/api/src/Scripts/partnerKeys.ts`, `docs/api/PUBLIC_API.md`, `apps/api/AGENTS.md` (partner paragraph).
- **Done:** limiter is consumed only on the failure path and skipped for valid keys (code path visible); eviction removes one entry at a time; `rotate` documented in PUBLIC_API.md.
- **Tests to propose:** valid key never limited; LRU order; rotate copies scopes and origins.
- **Flag:** none (only invalid keys and an operator CLI).

### SEC-13 Security metrics and alerts

- **Scope:** counters `api_auth_failures_total{surface,reason}` (partner, command) and `scraper_insis_responses_total{status_class}`; gauges `redis_memory_used_bytes` and `redis_maxmemory_bytes` from `INFO memory`, polled by the api (D13); Prometheus alerts for Redis memory over 80 % for 10 min, an auth-failure burst and an InSIS 403/429 rate, each with a new `runbook_url` annotation pointing at `docs/runbooks/security-incident.md` or `troubleshooting.md`. Labels stay bounded.
- **Files:** `apps/api/src/metrics.ts`, `apps/api/src/Middlewares/PartnerAuthMiddleware.ts`, `apps/api/src/Middlewares/CommandMiddleware.ts`, `apps/scraper/src/metrics.ts`, `apps/scraper/src/Services/InSISHTTPClientService.ts`, `deployment/monitoring/prometheus/rules/alerts.yml`, `docs/architecture/MONITORING.md`.
- **Done:** local `/metrics` lists the new series; `deployment/monitoring/validate.sh` passes. Every existing alert has promtool tests in `prometheus/tests/alerts.test.yml`; ask the owner before merge whether they will add tests for the three new alerts.
- **Tests to propose:** promtool unit tests for the three alerts.
- **Flag:** none (observability).

### SEC-14 Web headers and CSP Report-Only

- **Why:** nginx drops server-level `add_header` inside locations that set their own (`apps/web/nginx.conf:13-15` vs `:43,52,58`); there is no CSP.
- **Scope:** move security headers into an included snippet used in every `location` (with `always`); add `Permissions-Policy` and a `Content-Security-Policy-Report-Only` header: `default-src 'self'`, hashes for the inline scripts in `index.html`, `connect-src` for the API, Umami and Faro endpoints, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`. No enforcing CSP here (D3).
- **Files:** `apps/web/nginx.conf`, a new snippet under `apps/web/`, `apps/web/Dockerfile` (copy the snippet), `apps/web/vite.config.*` only if hashes are generated at build, `docs/web/INTERNALS.md`, `apps/web/AGENTS.md`.
- **Done:** web image builds; running it locally, `curl -sI` on `/`, an `/assets/*.js` file and `/favicon.ico` each show `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and the Report-Only CSP; browser console on the main pages shows no report for first-party scripts.
- **Tests to propose:** none (config).
- **Flag:** Report-Only is the flag; enforcement is a later decision.

### SEC-15 CI scanning and pnpm release age

- **Scope:** new `codeql.yml` (JavaScript/TypeScript and Actions; PRs and weekly; GitHub-hosted; least privilege; SHA-pinned; `timeout-minutes`); `actions/dependency-review-action` on PRs only (in `verify.yml`, or guarded with `if: github.event_name == 'pull_request'`, because `_verify.yml` also runs on push from `deploy.yml`); explicit `minimumReleaseAge: 4320` in `pnpm-workspace.yaml` (D15), a dated reason on each `minimumReleaseAgeExclude` entry, and the procedure for security fixes younger than the window in `dependency-updates.md`.
- **Files:** `.github/workflows/codeql.yml`, `.github/workflows/verify.yml` or `_verify.yml`, `pnpm-workspace.yaml`, `docs/runbooks/dependency-updates.md`.
- **Done:** actionlint clean; new actions SHA-pinned with `# vX.Y.Z`; `pnpm install --frozen-lockfile` succeeds; dependency review cannot run on push events.
- **Flag:** none (CI).

### SEC-16 Provenance upgrade, SBOM, pinned base images

- **Scope:** buildx already emits minimal provenance and `registry-cleanup.yml:6-7` keeps attestation manifests; upgrade to `provenance: mode=max` and `sbom: true`, add `actions/attest-build-provenance`, and grant `id-token: write` and `attestations: write` on the calling `build-*` jobs in `deploy.yml` (a reusable workflow cannot raise its caller's permissions); pin every `FROM` in the four Dockerfiles by digest. Dependabot's docker entries already cover `/apps/*` (`dependabot.yml:74-76`).
- **Files:** `.github/workflows/_build.yml`, `.github/workflows/deploy.yml` (build job permissions), `apps/{api,web,scraper,mcp}/Dockerfile`, `docs/runbooks/deploy-and-release.md`.
- **Done:** actionlint clean; every `FROM` has `@sha256:`; images build locally; owner runs `gh attestation verify` on the next build (O16).
- **Flag:** none. Toolkit-side verification is upstream (O15).

### SEC-17a Redis password off argv (with backups)

- **Scope:** move the Redis password out of the container command and healthcheck (config file or `REDISCLI_AUTH`), and update `deployment/backup/components.sh:55`, which currently reads it from `--requirepass`.
- **Files:** both compose files (redis service), `deployment/backup/components.sh`, `docs/runbooks/backups.md`, `docs/runbooks/secrets-and-config.md`.
- **Done:** compose config valid; `docker inspect` of a local Redis shows no password in `Args`; local `produce_redis` dry run (or the backup drill on development, owner) succeeds.
- **Flag:** none.

### SEC-17b Unprivileged, read-only web container

- **Scope:** switch web to an unprivileged nginx base on port 8080 (`nginx.conf:4` already uses `${PORT}`; set `ENV PORT=8080`); `apps/web/docker-entrypoint.sh` rewrites built files in `/usr/share/nginx/html` with `sed -i`, so change it to write runtime config to a writable location (for example a generated `config.js` on tmpfs) before enabling `read_only`; tmpfs for `/var/cache/nginx`, the pid dir and `/etc/nginx/conf.d`; update the web healthcheck and Traefik service port; `no-new-privileges` and `cap_drop: [ALL]`.
- **Files:** `apps/web/Dockerfile`, `apps/web/docker-entrypoint.sh`, `apps/web/index.html` or a web runtime-config module if the injection moves, both compose files (web service), `docs/architecture/CONTAINERS.md`, `apps/web/AGENTS.md`.
- **Done:** locally `docker run --read-only` with the tmpfs mounts serves the app with the right runtime config; compose config valid. Owner deploys to development first (O12).
- **Flag:** none; staged rollout by the owner.

### SEC-17c Node service container hardening

- **Scope:** `security_opt: [no-new-privileges:true]`, `cap_drop: [ALL]` and `read_only: true` (plus `tmpfs: /tmp`) on api, scraper and mcp in both compose files. The review found no runtime writes outside test helpers; confirm before enabling.
- **Files:** both compose files, `docs/architecture/CONTAINERS.md`, `deployment/AGENTS.md`.
- **Done:** compose config valid for both envs; dev deploy healthy (owner, O12).
- **Flag:** none; staged rollout by the owner.

### SEC-18 Monitoring exposure

- **Why:** Alloy's UI listens on `0.0.0.0:12345` on `public-network` with `docker.sock` and `/` mounted; `/stats` on the main domains routes the whole Umami app.
- **Scope:** split Faro ingestion into its own small Alloy service that is the only one on `public-network` (D16); the main Alloy leaves `public-network`, and Prometheus keeps scraping it on the monitoring network (`prometheus.yml:44`); narrow the `/stats` Traefik rule on the main domains to Umami's tracker script and collect endpoint. Grafana and `umami.<domain>` gating is owner step O10.
- **Files:** `deployment/monitoring/docker-compose.monitoring.yml`, `deployment/monitoring/alloy/*`, `deployment/monitoring/prometheus/prometheus.yml` if targets change, `docs/architecture/MONITORING.md`.
- **Done:** `validate.sh` passes; `docker compose config` shows only the Faro Alloy on `public-network`; the `/stats` router rule lists only tracker paths. Production check (`/stats/` dashboard returns 404, tracker loads) is owner step O17.
- **Flag:** none (operator-facing).

### SEC-19 Security policy, incident runbook, privacy fixes

- **Scope:** `.github/SECURITY.md` (how to report, scope, response time; matches `security.txt`); `docs/runbooks/security-incident.md` covering a leaked partner key, a leaked server secret (rotation via `secrets-and-config.md`), a compromised laptop, a compromised runner, an InSIS block or complaint, a GDPR breach with a 72-hour ÚOOÚ decision path and an internal breach log (Art. 33(5)), and lecturer takedown; link it from `docs/runbooks/README.md`; privacy pages (EN + CS) disclose `visitDays` in localStorage and backup retention, wording for owner approval.
- **Files:** `.github/SECURITY.md`, `docs/runbooks/security-incident.md`, `docs/runbooks/README.md`, `apps/web/src/pages/docs/en/legal/privacy.md`, `apps/web/src/pages/docs/cs/legal/privacy.md`.
- **Done:** `pnpm prettier --check` on the files passes; relative links resolve; the runbook marks unknowns (second responder, O13) as owner TODOs.
- **Flag:** none.

## Decisions

Decided here and marked **delegated**: the planner chose; the owner can revisit any of them.

| Id  | Question                             | Options                                                          | Choice                                | Why                                                                                                                                           |
| --- | ------------------------------------ | ---------------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Which jobs may run self-hosted?      | a) all, with fork check; b) trusted events only; c) none         | **b**, delegated                      | Removes PR and Dependabot code from the runner that holds deploy secrets; keeps fast trusted builds.                                          |
| D2  | ADR for runner tiers?                | ADR / runbook note                                               | **ADR 0007**, delegated               | Cross-cutting trust boundary.                                                                                                                 |
| D3  | CSP rollout                          | enforce / Report-Only / none                                     | **Report-Only**, delegated            | Umami, Faro and JSON-LD need validation first.                                                                                                |
| D4  | Redis exhaustion                     | limits + caps + alert / separate cache Redis with LRU            | **limits + caps + alert**, delegated  | No new infra; revisit if the alert fires.                                                                                                     |
| D5  | Client IP                            | hop-count `trust proxy` / read `CF-Connecting-IP`                | **hop count via env**, delegated      | `CF-Connecting-IP` is spoofable when the origin is not CF-only (shared host).                                                                 |
| D6  | Dead express-session                 | keep / remove                                                    | **remove**, delegated                 | Unused; carries `SameSite=None` config.                                                                                                       |
| D7  | Gmail credentials                    | keep / stop injecting / delete `EmailService`                    | **stop injecting**, delegated         | Removes the live secret; code deletion is separate cleanup.                                                                                   |
| D8  | Scraper User-Agent                   | keep Chrome UA / honest UA                                       | **keep, add override**; owner decides | Relationship decision tied to written InSIS permission (O9).                                                                                  |
| D9  | New limiters on by default?          | on / off                                                         | **off**, delegated                    | Repository rule for new user-facing behaviour.                                                                                                |
| D10 | Tests                                | agents write / owner writes                                      | **owner writes**, delegated           | Root `AGENTS.md` forbids agent-written tests.                                                                                                 |
| D11 | Where plans live                     | `.superpowers/` / `docs/dev/plans`                               | **`docs/dev/plans`**, delegated       | The planning request asked for repository docs.                                                                                               |
| D12 | Grafana and Umami admin gating       | Traefik IP allowlist / Cloudflare Access                         | **Cloudflare Access**, delegated      | No code, no lock-out from a changing home IP.                                                                                                 |
| D13 | Redis memory metric                  | `redis_exporter` / api polls `INFO memory`                       | **api polls**, delegated              | No new image.                                                                                                                                 |
| D14 | MCP CIMD                             | add / skip                                                       | **skip**, delegated                   | DCR still supported; CIMD adds SSRF surface.                                                                                                  |
| D15 | `minimumReleaseAge`                  | pnpm default 1440 / 4320 / 10080                                 | **4320**, delegated                   | 10080 would block Dependabot security updates, which skip the cooldown; 4320 still covers the typical worm window; exceptions are documented. |
| D16 | Alloy exposure                       | loopback UI / self-exporter + remote_write / separate Faro Alloy | **separate Faro Alloy**, delegated    | Loopback breaks Prometheus scraping Alloy; a separate receiver keeps the socket-mounting Alloy off the public network.                        |
| D17 | Limit iCal GET per IP?               | yes / no                                                         | **no**, delegated                     | Calendar providers poll from shared IPs; the id-format check already removes the abuse.                                                       |
| D18 | Fail mode of new `/courses` limiters | closed / open                                                    | **open**, delegated                   | A fail-closed limiter would turn a full Redis into a main-page outage (ADR 0003 pattern).                                                     |

## Owner-only steps

| Id  | Step                                                                                                                                                                                                     | When                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| O1  | **Quick win:** Settings → Actions → require approval for all outside contributors' fork PR workflows.                                                                                                    | Now                         |
| O2  | Say where the `hetzner` runner runs; make it ephemeral; move it off the production VPS if it is there.                                                                                                   | Before SEC-03's backup part |
| O3  | Make `RUNNER_TOKEN` a fine-grained single-repo token with expiry (or a GitHub App token).                                                                                                                | Any time                    |
| O4  | **Quick win:** enable secret scanning, push protection and private vulnerability reporting; ruleset on `main` (PR + Verify required, no force push); required reviewers on the `production` environment. | Now                         |
| O5  | In production, record `req.ip` next to `X-Forwarded-For` and `CF-Connecting-IP` for one request; report the hop count. O5b: confirm again after SEC-08.                                                  | Before SEC-08               |
| O6  | **Quick win:** `curl -sI https://<domain>/` and the API host to see which headers Infrastructure's Traefik adds.                                                                                         | Before SEC-14               |
| O7  | **Quick win:** revoke the Gmail app password if no email feature is planned; delete `API_SESSION_SECRET` and Gmail secrets after SEC-07.                                                                 | Now / after SEC-07          |
| O8  | Rotate `API_COMMAND_TOKEN`, `MCP_JWT_SECRET` and the Studolog key if their age is unknown.                                                                                                               | Any time                    |
| O9  | Get the InSIS permission in writing and name a VŠE contact; then decide D8.                                                                                                                              | Any time                    |
| O10 | **Quick win:** put `grafana.<domain>` and `umami.<domain>` behind Cloudflare Access.                                                                                                                     | Now                         |
| O11 | Enable `API_REQUEST_LIMITS_ENABLED`, `API_SSE_STREAM_CAP_ENABLED`, `MCP_REQUIRE_CLIENT_ID` in development; smoke-test the web app and MCP clients (Claude, Codex); then production.                      | After SEC-05/06/10          |
| O12 | Deploy SEC-17a-c to development first; promote after a clean day and a successful backup drill.                                                                                                          | After SEC-17a-c             |
| O13 | Approve privacy wording (EN + CS); name a second person for incidents.                                                                                                                                   | SEC-19                      |
| O14 | Merge `develop` → `main` only after SEC-01 lands.                                                                                                                                                        | Before the next release     |
| O15 | Upstream in the Toolkit repository: internal networks for data stores, backup tier retention, attestation verification at staging.                                                                       | Later                       |
| O16 | Run `gh attestation verify` on an image from the first build after SEC-16.                                                                                                                               | After SEC-16                |
| O17 | Check in production that `/stats/` no longer serves the Umami dashboard and the tracker still loads.                                                                                                     | After SEC-18                |

## Cut

| Item                                                | Why                                                                           |
| --------------------------------------------------- | ----------------------------------------------------------------------------- |
| MCP CIMD, MCP 2026-07-28 migration                  | D14; interoperability, own plan.                                              |
| HSTS preload                                        | One-way, low value.                                                           |
| Longer share/iCal ids                               | 48 bits plus id validation and the share GET limiter is enough.               |
| Separate cache Redis                                | D4.                                                                           |
| OpenSSF Scorecard, `pnpm audit` gate                | Overlap with CodeQL and dependency review.                                    |
| Ban `<img>` in syllabus markdown                    | Breaks content for little gain.                                               |
| Command URL validation in the api                   | Token-gated; scraper host allowlist covers it; would cross into the api lane. |
| Socket-proxy narrowing, Authenticated Origin Pulls  | Standalone ingress is not the current mode; owner follow-up.                  |
| Umami `CLIENT_IP_HEADER=cf-connecting-ip`           | Spoofable on the shared host, but only skews analytics.                       |
| Global Studolog quota cap, Redis-backed MCP limiter | Low likelihood; single MCP replica.                                           |

## Review log

**Reviewed 2026-12-02** by an independent adversarial pass against the brainstorm, the code and the repository rules. Changes applied:

- SEC-17 split into 17a (Redis password, with `deployment/backup/components.sh:55`, which reads `--requirepass`), 17b (web: `docker-entrypoint.sh` rewrites built files with `sed -i`, so `read_only` needs the injection moved first) and 17c (node services). Unprivileged nginx now lands before digest pinning (SEC-16).
- SEC-07 must move `app.set('trust proxy', 1)` out of the session block before deleting it (`app.ts:63-72`); Done grep added. Gmail injection removal moved here from SEC-17. `_deploy.yml` left alone to avoid a parallel write with SEC-03. Scraper's dead `connect-redis` added.
- SEC-05: no per-IP limiter on iCal GET (D17); `/courses` limiters fail open (D18); `ParserMiddleware.ts` added.
- SEC-16: build-job permissions live in the caller `deploy.yml`; reworded from "no provenance" to "upgrade to `mode=max` + SBOM"; dropped the unneeded `dependabot.yml` edit.
- SEC-15: dependency review limited to pull requests; `minimumReleaseAge` 4320 instead of 10080 (D15).
- SEC-06 reuses the existing process-wide `psubscribe` (`redisSubscriber.ts:28`); Done grep fixed (`createRedisSubscriber`, not `duplicate()`).
- SEC-18 redesigned around a separate Faro Alloy (D16), because loopback would break Prometheus scraping Alloy.
- SEC-11 no longer touches api command controllers.
- SEC-04 forbids renaming `share:`/`ical:` data keys and notes the one-time drop in backup-drill key counts.
- Lockfile and compose conflicts made explicit as lanes (SEC-10 → SEC-07; SEC-07 → SEC-17a-c → SEC-08). A second pass found that SEC-08 also edits api `Config.ts` and `docs/api/INTERNALS.md`, so it moved to the end of the api lane too. SEC-09 now follows SEC-06 in the api lane; SEC-12 follows SEC-05 only.
- SEC-03 no longer waits for O2 except for the backup-drill part. actionlint Docker fallback added. SEC-13 uses a new `runbook_url` annotation and asks the owner about promtool tests.

Rejected from the review:

- Running SEC-09 right after SEC-05 in parallel with SEC-06: both edit `docs/api/INTERNALS.md`, so they stay serial.
- "SEC-12 shares no file with the api lane": it shares `apps/api/AGENTS.md` with SEC-05, so it stays after SEC-05.
