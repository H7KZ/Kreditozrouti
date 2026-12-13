# SEC-14: Web headers and CSP Report-Only

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-14", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `apps/web/AGENTS.md`
- `docs/web/INTERNALS.md`
- https://web.dev/articles/strict-csp

**Why this chunk exists:** nginx drops server-level `add_header` inside any `location` that sets its own (`apps/web/nginx.conf:13-15` vs `:43,52,58`), so the web container sends none of its security headers. There is no CSP. **Precondition:** owner step O6 (which headers Infrastructure's Traefik already adds); if missing, proceed but note it.

## Scope

- Move security headers into a snippet included in every `location`, with `always`.
- Add `Permissions-Policy`.
- Add `Content-Security-Policy-Report-Only`: `default-src 'self'`; hashes for the inline scripts in `index.html`; `connect-src` for the API, Umami and Faro endpoints; `object-src 'none'`; `base-uri 'none'`; `frame-ancestors 'none'`.

## Out of scope

- An enforcing CSP (decision D3).
- Unprivileged nginx and read-only container (SEC-17b).
- Digest pinning (SEC-16).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `apps/web/nginx.conf`
- `a new header snippet under apps/web/`
- `apps/web/Dockerfile (copy the snippet)`
- `apps/web/vite.config.* (only if hashes are generated at build)`
- `docs/web/INTERNALS.md`
- `apps/web/AGENTS.md`

## Done when (show evidence for each)

- Web image builds.
- Running it locally, `curl -sI` on `/`, an `/assets/*.js` file and `/favicon.ico` each show `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and the Report-Only CSP.
- Browser console on the main pages shows no CSP report for first-party scripts (list any third-party reports).

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- None (config).

## Checks to run

- `pnpm --filter @kreditozrouti/web run lint`
- `pnpm --filter @kreditozrouti/web run type-check`
- `pnpm --filter @kreditozrouti/web run build`
- `docker build -f apps/web/Dockerfile -t kz-web-sec .`
- `pnpm format:check`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

Report-Only is the flag; enforcement is a later owner decision.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `fix(web): send security headers from every nginx location and add report-only CSP`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
