# Security brainstorm (2026-12)

Status: research input for [the security plan](../plans/2026-12-security.md). Dated 2026-12-02. Check the current code before acting on any line here; file:line references were taken on `develop` at `b7f61310`.

## Method

Four read-only research passes ran in parallel, one per angle, and their claims were spot-checked against the repository before merging:

| Prefix | Angle                                                                   |
| ------ | ----------------------------------------------------------------------- |
| `GAP`  | Application code: api, web, scraper, mcp, core                          |
| `OPS`  | Infrastructure, CI/CD and supply chain: workflows, Dockerfiles, Compose |
| `EXT`  | External standards and law, primary sources only                        |
| `RISK` | Threat model: abuse, privacy, cost, operations, incident response       |

The earlier app audit of 2026-08-22 (`.superpowers/reviews/app-audit-2026-08-22.md`, local and gitignored) was re-checked item by item.

## What already exists

Do not re-propose these.

- **Fixed since the 08-22 audit:** syllabus XSS (`apps/web/src/utils/markdown.ts:16`, DOMPurify), MCP OAuth open redirect (`apps/mcp/src/OAuth/RedirectUri.ts`), unbounded OAuth store and unthrottled OAuth routes (`OAuthStore.ts`, `apps/mcp/src/app.ts:24`), `MCP_JWT_SECRET` boot crash, MCP `trust proxy`, JWT `iss`/`aud`/`exp` and `code_verifier` length (`OAuthJWT.ts:56,68`), constant-time command token (`CommandMiddleware.ts:10-13`), required session secret in production, Faro session tracking off.
- **Partner API:** 256-bit hashed keys with constant-time compare, scope → origin → quota order, strict origin parser, problem+json that never echoes internals, quota fails open by [ADR 0003](../../adr/0003-partner-api-rate-limit-fails-open.md), visibility filter ([ADR 0004](../../adr/0004-public-api-is-partner-only-behind-hard-gates.md), [0005](../../adr/0005-browser-origins-are-bound-per-api-key.md)).
- **SQL:** Kysely parameterization, enum-mapped sort columns, FTS sanitizer (`CourseFilterBuilder.ts:283-313`).
- **Studolog:** fixed host, 3 s timeout, zod parse, ident regex, key server-side only.
- **Internal limiters** fail closed (`RateLimitMiddleware.ts:28-33`); helmet on the API; CORS allowlist with `/v1` split out; `/metrics` hidden behind the proxy check.
- **CI:** top-level `contents: read`, no `pull_request_target`, every action SHA-pinned, inputs passed through `env:`, narrow Dependabot auto-merge with cooldowns, pnpm build-script allowlist, frozen lockfile in images.
- **Deploy and data:** digest-pinned app images, SSH host fingerprint, atomic 0600 secret rendering, age-encrypted off-site backups with Object Lock and a weekly restore drill, prod phpMyAdmin loopback-only.
- **Ingress (standalone mode):** hardened TLS, HSTS, socket proxy without POST, read-only Traefik, CrowdSec + AppSec, CF-only origin firewall.
- `security.txt` present (`apps/web/public/.well-known/security.txt`, expires 2027-05-01).

## Findings

Severity: H high, M medium, L low. "Unverified" means only visible on the server or in GitHub settings.

### Confirmed, high

1. **The Deploy workflow on `develop` is invalid.** `deploy.yml:237-238` declares `runs-on` twice in the `release` job. Every push run on `develop` since `b7f61310` failed in 0 s (runs 45261994470, 45659547218). `main` still deploys because it does not have the change yet; merging `develop` → `main` would break production deploys. (OPS F05, RISK T-17)
2. **PR code and production secrets share one self-hosted runner.** `_verify.yml:46-59` runs `make install` and tests from PR code on the same `[self-hosted, hetzner]` label that `_deploy.yml:73` uses with the SSH deploy key and app secrets, and that `backup-verify.yml:105` uses with the age identity. The repository is public. The fork check in the picker (`_verify.yml:49,53`) does not stop a fork from editing the workflow file itself; only the GitHub "require approval for fork PR workflows" setting does (unverified). Where the runner lives is undocumented; `_build.yml:11-13` and `backups.md` say builds and the age key never run on the VPS. GitHub's own hardening guide says self-hosted runners should almost never be used with public repositories ([source](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions)). (OPS F01-F04, RISK T-16, EXT-01)
3. **Redis can be filled by anonymous traffic.** Redis runs with `maxmemory 256mb` and `noeviction` (`docker-compose.production.yml:457-460`). `POST /courses` has no rate limit and caches every distinct body for 300 s with up to 500 rows per page (`CoursesRoutes.ts:17`, `CoursesController.ts:52`); share and iCal bodies have no string-length caps and live 180 days. When Redis is full, BullMQ stops and the fail-closed limiters answer 429 on share, iCal, optimize and scrape. There is no Redis memory alert. (GAP F-03, RISK T-01/T-02)

### Confirmed, medium

4. **Share/iCal GET collides with rate-limiter keys.** `ShareGetController.ts:10,15` reads and extends `share:${id}`; the share limiter stores `share:ip:<ip>` (`RateLimitMiddleware.ts:45`). `GET /share/ip:<victim-ip>` extends the victim's limiter key to 180 days, locking them out of share creation. Same for `ical:` (`RateLimitMiddleware.ts:37`). `:id` is never format-checked and GET has no limiter. (GAP F-01)
5. **SSE scrape-status streams are unbounded.** Each `GET /courses/:id/scrape/status` opens its own Redis connection (`CourseScraperController.ts:34`) for up to 5 minutes, with no limiter (`CoursesRoutes.ts:23`). (GAP F-02, RISK T-03)
6. **Web security headers are not sent by nginx.** `apps/web/nginx.conf:13-15` sets them at server level, but `location /`, `/assets` and the image location each have their own `add_header` (`:43,52,58`), so nginx drops the server-level ones. There is no CSP anywhere. Ingress headers apply only in standalone mode; on the shared host they depend on Infrastructure's Traefik (unverified). (GAP F-15, OPS F32)
7. **Per-IP limits may bucket by Cloudflare edge.** `trust proxy 1` in `apps/api/src/app.ts:64` and `apps/mcp/src/app.ts:15`. With Cloudflare → Traefik → app, `req.ip` may be the edge IP. Needs one live check. (GAP F-12, RISK T-04)
8. **MCP DCR payloads are unbounded.** `OAuthRoutes.ts:45,61` cap neither `redirect_uris` count/length nor `client_name`; 10k clients × ~100 kB each fits in the store's cap. The token endpoint skips the `client_id` check when `client_id` is omitted (`OAuthRoutes.ts:146`). (GAP F-06/F-07)
9. **Scraper egress has no timeout and no host allowlist.** `InSISHTTPClientService.ts:43` uses `Axios.create()` with no `timeout`, `maxContentLength` or redirect cap. `HTMLUtils.ts:34` passes any absolute `http…` link through, and the command routes accept any `url` (`RunInSISCourseScraperController.ts:6-8`). (GAP F-19/F-20, RISK T-08, EXT-13)
10. **No security-event monitoring.** Partner auth failures, `/commands` 401s, InSIS 403/429 and Redis memory produce no metric or alert. (RISK T-09/T-11/T-13)
11. **Containers run without hardening.** No `no-new-privileges`, `cap_drop` or `read_only` on any app service in the production compose; web runs nginx as root; base images are tags, not digests. (OPS F21/F22/F24, EXT-14)
12. **Monitoring UIs are reachable on the internet with password only.** Grafana and Umami (`monitoring.yml:198-204,278-302`); the whole Umami app is routed under `/stats`. Alloy's UI listens on `0.0.0.0:12345` on `public-network` with no auth and mounts `docker.sock` and `/` (`monitoring.yml:118-135`). (OPS F29/F30)
13. **No incident or breach procedure.** No security-incident runbook, no GDPR Art. 33 72-hour process or internal breach log, no key-rotation command. (RISK T-19, EXT-11)
14. **No build provenance, SAST or dependency review in CI.** No CodeQL, `dependency-review-action`, attestations or SBOM (`_build.yml:123-145`). `minimumReleaseAge` relies on the pnpm default (1 day) while Dependabot waits 7. (OPS F14/F15/F19, EXT-02/EXT-09/EXT-10)

### Confirmed, low

15. 500 responses echo `err.message` for non-`ApiError` (`ErrorHandler.ts:24`). (F-05)
16. Dead `express-session` with `sameSite:'none'` and unused parsers (`app.ts:52-74`, `ParserMiddleware.ts`). (F-14)
17. ICS text escaping skips `\r` (`ICalService.ts:22-23`). (F-26, T-05)
18. Scrape limiter keys on the raw `:id`, so `123`, `0123`, `123x` are separate buckets (`RateLimitMiddleware.ts:76`). (F-13)
19. No pino `redact`; request bodies logged for `/courses`; client IPs kept 24 h in `metrics:errors:recent` (`LoggerMiddleware.ts:52-64`). (F-27)
20. Partner auth: each random well-formed key costs a MySQL lookup, and the cache clears completely at 1000 entries (`PartnerAuthService.ts:78`); no rotate command. (F-22, T-10/T-11)
21. Gmail credentials are injected into production api but `EmailService` has no callers (`docker-compose.production.yml:54-55`). (T-14)
22. `security.txt` `Policy:` points to the GitHub security policy, but there is no `SECURITY.md`. (F41)
23. Redis password on argv and in the healthcheck (`production.yml:455-469`). (F25)
24. `persist-credentials` not disabled in several checkouts. (F10)
25. MCP tools return raw `err.message` and do not frame scraped text as untrusted data (`CourseTools.ts:48,71`). (T-06)
26. helmet is mounted after `/assets` (`app.ts:35,46`); MCP has no helmet and keeps `x-powered-by`. (F-16)
27. Privacy page does not disclose `visitDays` in localStorage or backup retention. (F-31, T-20)

### Owner-verifiable (not visible in the repository)

- Fork-PR approval setting, branch rulesets on `main`, environment reviewers, secret scanning and push protection.
- Runner host, whether it is ephemeral, and whether other repositories share it.
- Real client IP seen by the API in production.
- Which headers Infrastructure's Traefik adds on the shared host.
- Scope and expiry of `RUNNER_TOKEN`; age and rotation of `API_COMMAND_TOKEN`, `MCP_JWT_SECRET`, Studolog key.
- Whether the Gmail app password is still active.
- InSIS permission in writing; a named contact at VŠE.

## External requirements that apply

Sources fetched 2026-12-02 unless marked.

| Source                                                                                                                                                                                                | Date                 | Applies as                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [OWASP ASVS 5.0.0](https://github.com/OWASP/ASVS/releases)                                                                                                                                            | 2025-05-30           | Target **Level 2**. V3 frontend headers/CSP, V8/V9 token validation, V10 OAuth, V13/V14 config and data protection.                                                  |
| [OWASP Top 10:2025](https://top10.owasp.org/2025)                                                                                                                                                     | 2025                 | A02 misconfiguration (headers), **A03 supply chain** (runner, npm), A10 exceptional conditions (fail-open is a documented choice, ADR 0003).                         |
| [OWASP API Top 10 2023](https://owasp.org/API-Security/editions/2023/en/0x11-t10/)                                                                                                                    | 2023 (not refetched) | API4 resource consumption (Redis, SSE, DCR), API10 unsafe consumption (InSIS HTML).                                                                                  |
| [MCP authorization, rev 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) and [changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog) | 2026-07-28           | Audience validation (done), DCR deprecated in favour of Client ID Metadata Documents, RFC 9207 `iss` SHOULD, `code_challenge_methods_supported` required by clients. |
| [MCP security best practices](https://modelcontextprotocol.io/specification/2025-11-25/basic/security_best_practices)                                                                                 | 2025-11-25           | Confused-deputy consent applies only to proxy servers; auto-approve is fine here.                                                                                    |
| [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700)                                                                                                                                                    | 2025-01              | PKCE everywhere, exact redirect match, audience-restricted tokens.                                                                                                   |
| [RFC 9207](https://datatracker.ietf.org/doc/html/rfc9207)                                                                                                                                             | 2022-03              | `iss` in the authorization response.                                                                                                                                 |
| [RFC 9116](https://www.rfc-editor.org/rfc/rfc9116)                                                                                                                                                    | 2022-04              | Contact + Expires (< 1 year) present; Policy should resolve.                                                                                                         |
| [web.dev strict CSP](https://web.dev/articles/strict-csp)                                                                                                                                             | living               | Hash-based CSP for a static SPA, Report-Only first.                                                                                                                  |
| [GitHub Actions hardening](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions)                                                      | living               | No self-hosted runners for untrusted code on public repos; least-privilege tokens.                                                                                   |
| [CISA npm compromise alert](https://www.cisa.gov/news-events/alerts/2025/09/23/widespread-supply-chain-compromise-impacting-npm-ecosystem)                                                            | 2025-09-23           | Release-age delay, MFA, secret scanning, rotate after incident.                                                                                                      |
| [pnpm settings](https://pnpm.io/settings/dependency-resolution)                                                                                                                                       | living               | `minimumReleaseAge` (default 1440 min), `trustPolicy`.                                                                                                               |
| [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj) Art. 32-34                                                                                                                                      | 2016                 | 72 h notification to ÚOOÚ, internal breach log for every breach (Art. 33(5)).                                                                                        |

**Not applicable:** EU Cyber Resilience Act (hosted, non-monetised service; [EC page](https://digital-strategy.ec.europa.eu/en/policies/cra-open-source), recital 12 not re-verified), NIS2 / zákon 264/2025 Sb. (no regulated service, below size thresholds), ASVS Level 3, SLSA L3 / npm trusted publishing (no packages published), MCP confused-deputy consent (not a proxy).

## Idea list

Value H/M/L, effort S/M/L, change risk H/M/L. Ideas merged across angles keep every source id.

| Id   | Idea                                                                                                                                                             | Value      | Effort | Risk | Sources                               |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------ | ---- | ------------------------------------- |
| I-01 | Fix the duplicate `runs-on` in `deploy.yml`, add `timeout-minutes`                                                                                               | H          | S      | L    | OPS-04, RISK-10                       |
| I-02 | Runner trust tiers: PR verify, Dependabot auto-merge and backup drill on GitHub-hosted; self-hosted only for trusted push/dispatch; `persist-credentials: false` | H          | S-M    | L    | OPS-01, EXT-01, RISK-10               |
| I-03 | Owner: require approval for fork PR workflows; document runner host; ephemeral runner; narrow `RUNNER_TOKEN`                                                     | H          | S      | L    | OPS-02/03/05, EXT-16                  |
| I-04 | Validate share/iCal ids, move limiter keys to an `rl:` namespace, add GET limiter, normalize scrape limiter key                                                  | M          | S      | L    | GAP-01, GAP-12                        |
| I-05 | Request bounds: per-IP limiter on `/courses` and `/study_plans`, zod array/string caps, share/iCal body cap                                                      | H          | M      | M    | GAP-05/06, RISK-01                    |
| I-06 | SSE: shared subscriber with in-process fan-out, per-IP stream cap                                                                                                | H          | M      | M    | GAP-03, RISK-02                       |
| I-07 | Verify real client IP, then fix `trust proxy` in api and mcp                                                                                                     | H if wrong | S      | M    | GAP-02, RISK-03                       |
| I-08 | Web headers: shared nginx include, CSP in Report-Only                                                                                                            | M          | M      | M    | GAP-04, OPS-14, EXT-03                |
| I-09 | MCP: cap DCR payloads, require `client_id` at token endpoint, RFC 9207 `iss`, helmet, generic tool errors, untrusted-data framing                                | M          | S-M    | L    | GAP-07/15, RISK-08, EXT-05/06         |
| I-10 | Scraper egress: timeout, size cap, redirect cap, InSIS host allowlist for parsed and command URLs                                                                | M          | S      | L    | GAP-10, RISK-06, EXT-13               |
| I-11 | API hygiene: generic 500, remove dead session and parsers, helmet before `/assets`, ICS `\r`                                                                     | L-M        | S      | L    | GAP-08/09/15, RISK-05                 |
| I-12 | Logging: pino `redact`, stop storing raw IPs, drop body log                                                                                                      | L-M        | S      | L    | GAP-11                                |
| I-13 | Partner auth: failed-auth per-IP limiter, LRU cache, `rotate` command                                                                                            | M          | M      | L    | GAP-14, RISK-13                       |
| I-14 | Security metrics and alerts: partner auth failures, command 401s, InSIS 403/429, Redis memory                                                                    | H          | M      | L    | RISK-04                               |
| I-15 | Supply chain: explicit `minimumReleaseAge`, CodeQL, dependency review, provenance + SBOM + attestation, digest-pinned base images                                | M          | M      | L    | OPS-07/08/09/10, EXT-02/09/10         |
| I-16 | Container hardening: `no-new-privileges`, `cap_drop`, `read_only` + tmpfs, unprivileged nginx, Redis password off argv, drop unused Gmail secret                 | M          | M-L    | M    | OPS-11/16, EXT-14, RISK-09            |
| I-17 | Monitoring exposure: Alloy UI off public network, admin gating for Grafana/Umami, `/stats` routes only tracker paths                                             | M          | M      | M    | OPS-12/13                             |
| I-18 | Docs: `SECURITY.md`, security-incident runbook with GDPR breach log, privacy page fixes (EN + CS)                                                                | H          | S      | L    | OPS-18, RISK-11/12, EXT-11/15, GAP-16 |
| I-19 | Owner: branch ruleset on `main`, secret scanning + push protection, environment reviewers on `production`                                                        | M          | S      | L    | OPS-06/08/20, EXT-09/16               |
| I-20 | Owner: written InSIS permission, then an honest scraper User-Agent                                                                                               | H goodwill | S      | L    | RISK-07                               |

## Rejected and why

| Idea                                                                                                          | Why not now                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| MCP Client ID Metadata Documents (EXT-04)                                                                     | DCR is deprecated but still supported; CIMD adds an outbound-fetch SSRF surface for no security gain on public data. Revisit when clients drop DCR. |
| Full MCP 2026-07-28 migration (EXT-08)                                                                        | Interoperability work, not security. Own plan.                                                                                                      |
| HSTS preload (EXT-12)                                                                                         | One-way, low value, needs every subdomain on HTTPS forever.                                                                                         |
| Longer share/iCal ids (GAP-13)                                                                                | 48 bits plus the new GET limiter is enough for low-sensitivity data.                                                                                |
| Separate Redis instance for cache with `allkeys-lru`                                                          | Larger infra change; limits, caps and an alert cover the risk first. Recorded as decision D4.                                                       |
| Ban `<img>` in syllabus markdown (RISK-14)                                                                    | Low value; breaks legitimate content.                                                                                                               |
| OpenSSF Scorecard action                                                                                      | Overlaps CodeQL plus the owner settings; adds noise.                                                                                                |
| Toolkit-level internal networks, socket-proxy narrowing, Cloudflare Authenticated Origin Pulls (OPS-15/17/19) | Upstream Toolkit or shared-host scope, or ingress not used in the current mode. Listed as owner follow-ups.                                         |
| Server-side feedback formula guard (RISK-15)                                                                  | Feedback lives in Umami; guard on export is the owner's spreadsheet step.                                                                           |
| Global Studolog quota cap (T-12)                                                                              | Low likelihood; cache + per-IP limit already bound it.                                                                                              |
| Redis-backed MCP rate-limit store (F-10)                                                                      | MCP runs one replica; in-memory is correct today.                                                                                                   |
| `pnpm audit` gate in CI                                                                                       | Dependency review on PRs covers new advisories with less noise.                                                                                     |

## Open questions

1. Where does the `hetzner` runner run, is it ephemeral, and is it shared with other repositories?
2. Is "require approval for fork PR workflows" on?
3. What `req.ip` does the API log for a real request in production?
4. Which security headers does Infrastructure's Traefik add on the shared host?
5. Is the Gmail app password still live, and is any email feature planned?
6. Is the InSIS permission in writing? Who at VŠE is the contact?
7. When were `API_COMMAND_TOKEN`, `MCP_JWT_SECRET` and the Studolog key last rotated?
8. Who is the second person able to act in an incident?
9. How long are backup weekly and pinned tiers kept (Toolkit setting)?
