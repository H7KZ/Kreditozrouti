# Security plan: chunk prompts

Paste-ready prompts for [the security plan](../2026-12-security.md). Each file stands alone: context links, scope, out of scope, done criteria, proposed tests, checks, flag and commit message. No prompt pushes, merges or opens a pull request.

## Before you start

Owner quick wins that need no code: O1 (fork PR approval), O4 (secret scanning, rulesets), O6 (check live headers), O7 (revoke the Gmail app password), O10 (Cloudflare Access for Grafana and Umami). See the plan's owner-only steps.

## Run order

Run a wave's prompts in parallel, each in its own session or worktree. Start a prompt only when everything in its "Waits for" column is committed.

| Wave | Prompt                                                   | Waits for                        |
| ---- | -------------------------------------------------------- | -------------------------------- |
| 1    | [SEC-01](SEC-01.md) Fix invalid `deploy.yml`             | –                                |
| 1    | [SEC-02](SEC-02.md) ADR 0007: runner trust tiers         | –                                |
| 1    | [SEC-04](SEC-04.md) Share/iCal key collision             | –                                |
| 1    | [SEC-10](SEC-10.md) MCP OAuth and output hardening       | –                                |
| 1    | [SEC-11](SEC-11.md) Scraper egress bounds                | –                                |
| 1    | [SEC-14](SEC-14.md) Web headers and CSP Report-Only      | O6 (recommended)                 |
| 1    | [SEC-18](SEC-18.md) Monitoring exposure                  | –                                |
| 1    | [SEC-19](SEC-19.md) Security policy and incident runbook | –                                |
| 2    | [SEC-03](SEC-03.md) Runner trust tiers in workflows      | SEC-01, SEC-02 (backup part: O2) |
| 2    | [SEC-07](SEC-07.md) API hygiene and dead secrets         | SEC-04, SEC-10                   |
| 3    | [SEC-05](SEC-05.md) API request bounds                   | SEC-07                           |
| 3    | [SEC-15](SEC-15.md) CI scanning and pnpm release age     | SEC-03                           |
| 4    | [SEC-06](SEC-06.md) SSE fan-out and stream cap           | SEC-05                           |
| 4    | [SEC-12](SEC-12.md) Partner auth path                    | SEC-05                           |
| 4    | [SEC-17a](SEC-17a.md) Redis password off argv            | SEC-07                           |
| 5    | [SEC-09](SEC-09.md) Log redaction                        | SEC-06                           |
| 5    | [SEC-13](SEC-13.md) Security metrics and alerts          | SEC-11, SEC-12, SEC-18, SEC-19   |
| 5    | [SEC-17b](SEC-17b.md) Unprivileged, read-only web        | SEC-14, SEC-17a                  |
| 6    | [SEC-16](SEC-16.md) Provenance, SBOM, pinned images      | SEC-15, SEC-17b                  |
| 6    | [SEC-17c](SEC-17c.md) Node service hardening             | SEC-17b                          |
| 7    | [SEC-08](SEC-08.md) Client IP behind proxies             | SEC-09, SEC-10, SEC-17c, O5      |

SEC-08 runs last: it shares api `Config.ts` and `docs/api/INTERNALS.md` with the api lane and both compose files with SEC-07 and SEC-17a-c.

## Never in parallel

| Shared files                                                                           | Chunks (serial in this order)                       |
| -------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `.github/workflows/*`                                                                  | SEC-01 → SEC-03 → SEC-15 → SEC-16                   |
| api `Config.ts`, `RateLimitMiddleware.ts`, `CoursesRoutes.ts`, `docs/api/INTERNALS.md` | SEC-04 → SEC-07 → SEC-05 → SEC-06 → SEC-09 → SEC-08 |
| `apps/api/AGENTS.md`                                                                   | SEC-05 → SEC-12                                     |
| `pnpm-lock.yaml`                                                                       | SEC-10 → SEC-07                                     |
| Compose files, `render-env.sh`, `secrets-and-config.md`                                | SEC-07 → SEC-17a → SEC-17b → SEC-17c → SEC-08       |
| `apps/web/Dockerfile`                                                                  | SEC-14 → SEC-17b → SEC-16                           |
| Monitoring files, `MONITORING.md`                                                      | SEC-18 → SEC-13                                     |
| `apps/mcp/src/app.ts`                                                                  | SEC-10 → SEC-08                                     |

## After each chunk

Owner reviews the commit, decides on the proposed tests, then flips flags per O11 and stages container changes per O12.
