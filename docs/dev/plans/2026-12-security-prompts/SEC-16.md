# SEC-16: Provenance upgrade, SBOM, pinned base images

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-16", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `docs/runbooks/deploy-and-release.md`
- `deployment/AGENTS.md`
- `.github/workflows/registry-cleanup.yml:6-7`

**Why this chunk exists:** buildx emits minimal provenance by default and `registry-cleanup.yml` keeps attestation manifests, but there is no `mode=max` provenance, SBOM or signed attestation, and base images are tags without digests (`apps/*/Dockerfile`).

## Scope

- `docker/build-push-action` in `_build.yml`: `provenance: mode=max`, `sbom: true`.
- Add `actions/attest-build-provenance` (SHA-pinned).
- Grant `id-token: write` and `attestations: write` on the calling `build-*` jobs in `deploy.yml`: a reusable workflow cannot raise its caller's permissions.
- Pin every `FROM` in the four Dockerfiles by digest. Dependabot docker entries already cover `/apps/*` (`dependabot.yml:74-76`); do not edit `dependabot.yml`.

## Out of scope

- Toolkit-side attestation verification (upstream, O15).
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `.github/workflows/_build.yml`
- `.github/workflows/deploy.yml (build job permissions only)`
- `apps/api/Dockerfile`
- `apps/web/Dockerfile`
- `apps/scraper/Dockerfile`
- `apps/mcp/Dockerfile`
- `docs/runbooks/deploy-and-release.md`

## Done when (show evidence for each)

- actionlint clean.
- Every `FROM` has `@sha256:`.
- All four images build locally.
- Report: owner runs `gh attestation verify` on the next build (O16).

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- None (CI).

## Checks to run

- `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`
- `pnpm format:check`
- `docker build for each of the four Dockerfiles`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `ci: attest images with full provenance and SBOM, pin base images by digest`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
