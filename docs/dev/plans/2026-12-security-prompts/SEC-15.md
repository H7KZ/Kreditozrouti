# SEC-15: CI scanning and pnpm release age

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-15", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `docs/runbooks/dependency-updates.md`
- `deployment/AGENTS.md`
- `.github/dependabot.yml`
- https://pnpm.io/settings/dependency-resolution

**Why this chunk exists:** No CodeQL or dependency review in CI. `minimumReleaseAge` relies on the pnpm default (1 day) while Dependabot waits 7 days; npm worms in 2025 (CISA alert 2025-09-23) were caught within days.

## Scope

- New `.github/workflows/codeql.yml`: JavaScript/TypeScript and Actions; pull requests and weekly; GitHub-hosted; least-privilege permissions; SHA-pinned actions with `# vX.Y.Z`; `timeout-minutes`.
- `actions/dependency-review-action` on pull requests only (in `verify.yml`, or guarded with `if: github.event_name == 'pull_request'` because `_verify.yml` also runs on push from `deploy.yml`).
- `pnpm-workspace.yaml`: explicit `minimumReleaseAge: 4320`; give each `minimumReleaseAgeExclude` entry a dated reason or remove it.
- Document in `dependency-updates.md` how to land a security fix younger than the window.

## Out of scope

- Provenance and SBOM (SEC-16).
- Scorecard (cut).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `.github/workflows/codeql.yml`
- `.github/workflows/verify.yml or .github/workflows/_verify.yml`
- `pnpm-workspace.yaml`
- `docs/runbooks/dependency-updates.md`

## Done when (show evidence for each)

- actionlint clean.
- New actions SHA-pinned.
- `pnpm install --frozen-lockfile` succeeds.
- Dependency review cannot run on push events.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- None (CI).

## Checks to run

- `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`
- `pnpm format:check`
- `pnpm install --frozen-lockfile`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None (CI).

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `ci: add CodeQL, dependency review and an explicit pnpm release age`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
