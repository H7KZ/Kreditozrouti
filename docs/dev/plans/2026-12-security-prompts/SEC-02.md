# SEC-02: ADR 0007: CI runner trust tiers

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-02", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `docs/adr/0006-repository-standard-and-ingress-modes.md`
- `deployment/AGENTS.md`
- `.github/workflows/_verify.yml (runner picker)`

**Why this chunk exists:** The self-hosted runner (`[self-hosted, hetzner]`) runs PR code and Dependabot updates (`_verify.yml:46-59`) and later holds the SSH deploy key (`_deploy.yml:73,100-143`) and the backup age identity (`backup-verify.yml:105,119-124`). The repository is public. GitHub says self-hosted runners should almost never be used with public repositories: https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions

## Scope

- Write `docs/adr/0007-ci-runner-trust-tiers.md` in the style of the existing ADRs: Context, Decision, Consequences.
- Decision: untrusted tier (pull requests, Dependabot, any job running code from an unmerged ref) always on GitHub-hosted runners; trusted tier (push to `develop`/`main`, `workflow_dispatch`, schedules) may use self-hosted with hosted fallback; the backup restore drill never runs on the production host; the runner should be ephemeral and must not share a host user with deploy secrets.
- Record the options considered: (a) all jobs self-hosted with the fork check, (b) trusted events only (chosen), (c) no self-hosted runner.
- Add the ADR to the Records list in `docs/README.md`.

## Out of scope

- Workflow edits (SEC-03).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `docs/adr/0007-ci-runner-trust-tiers.md`
- `docs/README.md`

## Done when (show evidence for each)

- ADR exists with the three sections and cites the GitHub hardening guide.
- `docs/README.md` links it.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- None.

## Checks to run

- `pnpm exec prettier --check <changed files>`
- `check that every relative link you added resolves to an existing file`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `docs(adr): record CI runner trust tiers (ADR 0007)`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
