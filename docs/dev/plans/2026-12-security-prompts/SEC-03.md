# SEC-03: Runner trust tiers in workflows

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-03", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `docs/adr/0007-ci-runner-trust-tiers.md`
- `deployment/AGENTS.md`
- `docs/runbooks/deploy-and-release.md`

**Why this chunk exists:** Apply ADR 0007 so PR and Dependabot code never runs on the runner that later holds deploy secrets.

## Scope

- `_verify.yml`: pick the self-hosted runner only when `github.event_name != 'pull_request'`; pull requests always use GitHub-hosted.
- `dependabot-auto-merge.yml`: never self-hosted.
- Add `persist-credentials: false` to every `actions/checkout` that is not followed by a `git push` in the same job.
- Fix the comment at `_build.yml:11-13` so it matches reality.
- Document the runner (labels, tier, where it may run) in `docs/runbooks/deploy-and-release.md`.
- `backup-verify.yml`: only if the owner has answered where the runner lives (plan step O2) and it is the production host, move the drill to GitHub-hosted. Otherwise leave it and say so in your report.

## Out of scope

- `deploy.yml` `release` job (SEC-01).
- Vendored toolkit files.
- CodeQL or dependency review (SEC-15).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `.github/workflows/*.yml`
- `docs/runbooks/deploy-and-release.md`
- `deployment/AGENTS.md (only if an invariant changes)`

## Done when (show evidence for each)

- actionlint clean.
- `_verify.yml` runner selection contains the event guard.
- Every checkout without a later push has `persist-credentials: false` (list them in the report).
- All `uses:` stay SHA-pinned with `# vX.Y.Z`; every job keeps `timeout-minutes`.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- None (workflow). Owner confirms the next PR run lands on `ubuntu-*`.

## Checks to run

- `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`
- `pnpm format:check`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None (CI policy).

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `ci: keep pull request and Dependabot jobs off the self-hosted runner`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
