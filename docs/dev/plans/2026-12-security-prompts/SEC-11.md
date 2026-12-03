# SEC-11: Scraper egress bounds

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-11", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `apps/scraper/AGENTS.md`
- `docs/scraper/INTERNALS.md`
- `docs/adr/0002-global-insis-rate-limit-not-a-concurrency-knob.md`

**Why this chunk exists:** `InSISHTTPClientService.ts:43` uses `Axios.create()` with no `timeout`, `maxContentLength` or redirect cap; a hung InSIS socket blocks a job indefinitely. `HTMLUtils.ts:34` and `ExtractInSISCatalogService.ts:94` follow any absolute `http...` link found in scraped HTML.

## Scope

- axios `timeout` (about 30 s, configurable), `maxContentLength`, `maxRedirects` (about 3).
- Follow absolute links only when their host is the InSIS host from `apps/scraper/src/Config/Config.ts`; log and skip others.
- Optional User-Agent override env var (no prefix, scraper convention) whose default is today's value.

## Out of scope

- API command controllers (cut).
- The global InSIS rate limit (ADR 0002).
- Changing the default User-Agent (owner decision D8).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `apps/scraper/src/Services/InSISHTTPClientService.ts`
- `apps/scraper/src/Utils/HTMLUtils.ts`
- `apps/scraper/src/Utils/HTTPUtils.ts`
- `apps/scraper/src/Services/ExtractInSISCatalogService.ts`
- `apps/scraper/src/Config/Config.ts`
- `docs/scraper/INTERNALS.md`
- `apps/scraper/AGENTS.md`

## Done when (show evidence for each)

- The HTTP client sets all three limits.
- Non-InSIS absolute links are skipped with a log line.
- Existing scraper tests pass on the current fixtures.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- Host allowlist cases: subdomain, IP literal, scheme.
- Timeout surfaces as a retryable job error.

## Checks to run

- `pnpm --filter @kreditozrouti/scraper run lint`
- `pnpm --filter @kreditozrouti/scraper run type-check`
- `pnpm --filter @kreditozrouti/scraper run build`
- `pnpm --filter @kreditozrouti/scraper run test`
- `pnpm format:check`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None (not user-facing). UA override defaults to the current value.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `fix(scraper): bound InSIS requests and only follow InSIS links`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
