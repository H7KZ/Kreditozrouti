# SEC-10: MCP OAuth and output hardening

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-10", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `apps/mcp/AGENTS.md`
- `docs/mcp/README.md`
- https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- https://datatracker.ietf.org/doc/html/rfc9207

**Why this chunk exists:** DCR accepts unbounded `redirect_uris` and `client_name` (`OAuthRoutes.ts:45,61`), so 10k registrations can hold ~1 GB. The token endpoint skips the `client_id` check when it is omitted (`OAuthRoutes.ts:146`). There is no RFC 9207 `iss`. Tools return raw `err.message` (`CourseTools.ts:48,71`, `OptimizerTools.ts:55`, `TimetableTools.ts:97`). No helmet; `x-powered-by` on.

## Scope

- Cap DCR payloads: at most 10 `redirect_uris`, 512 chars each, `client_name` 100 chars; 400 on excess.
- Add `iss` to authorization responses and `authorization_response_iss_parameter_supported: true` to AS metadata.
- Confirm `code_challenge_methods_supported: ["S256"]` in metadata and that JWT verification pins `alg`.
- Require `client_id` at the token endpoint when the flag is on.
- Add `helmet` and disable `x-powered-by`.
- Tool and resource handlers return generic error text and log the real error; tool descriptions say returned course text is data from InSIS, not instructions.

## Out of scope

- Client ID Metadata Documents and the 2026-07-28 protocol migration (cut).
- Lecturer data (must stay out of MCP output).
- `trust proxy` (SEC-08).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `apps/mcp/src/OAuth/OAuthRoutes.ts`
- `apps/mcp/src/OAuth/OAuthJWT.ts`
- `apps/mcp/src/OAuth/OAuthStore.ts`
- `apps/mcp/src/app.ts`
- `apps/mcp/src/Config/Config.ts`
- `apps/mcp/src/Tools/*.ts`
- `apps/mcp/src/Resources/*.ts`
- `apps/mcp/package.json`
- `pnpm-lock.yaml`
- `docs/mcp/README.md`
- `apps/mcp/AGENTS.md`

## Done when (show evidence for each)

- DCR schema has the caps.
- The authorize redirect includes `iss`; metadata contains both fields.
- No tool or resource returns `err.message` / `error.message` to clients.
- Report: owner smoke-tests Claude and Codex with the flag off and on (O11).

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- DCR caps.
- `iss` present on the redirect.
- Token exchange without `client_id` rejected when the flag is on.

## Checks to run

- `pnpm --filter @kreditozrouti/mcp run lint`
- `pnpm --filter @kreditozrouti/mcp run type-check`
- `pnpm --filter @kreditozrouti/mcp run build`
- `pnpm boundaries`
- `pnpm format:check`
- `pnpm install --frozen-lockfile`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

`MCP_REQUIRE_CLIENT_ID`, default `false`.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `fix(mcp): bound client registration, add RFC 9207 iss and hide internal errors`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
