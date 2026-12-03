# SEC-01: Fix invalid deploy.yml

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-01", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `deployment/AGENTS.md`
- `docs/runbooks/deploy-and-release.md`

**Why this chunk exists:** `.github/workflows/deploy.yml:237-238` declares `runs-on` twice in the `release` job. Every Deploy run on `develop` since commit `b7f61310` failed in 0 s. Merging `develop` into `main` would break production deploys.

## Scope

- Keep exactly one `runs-on` in the `release` job: the runner-picker output, matching the other jobs in the file.
- Add `timeout-minutes` to the `release` job (the repository standard requires it on every job).

## Out of scope

- Any other workflow, the runner-picker logic, self-hosted vs hosted policy (that is SEC-03).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `.github/workflows/deploy.yml`

## Done when (show evidence for each)

- actionlint reports no error for `deploy.yml`.
- The `release` job has one `runs-on` and a `timeout-minutes`.
- Report: the owner must confirm the next Deploy run on `develop` starts jobs.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- None (workflow).

## Checks to run

- `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`
- `pnpm format:check`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None (fix).

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `fix(ci): remove duplicate runs-on in deploy release job`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
