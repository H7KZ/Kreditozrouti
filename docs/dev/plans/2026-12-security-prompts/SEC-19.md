# SEC-19: Security policy, incident runbook, privacy fixes

Paste this whole file into a fresh agent session at the repository root (`develop` branch, or a branch cut from it).

## Context

- Plan: `docs/dev/plans/2026-12-security.md`, section "SEC-19", plus "Rules for every chunk" and "Decisions".
- Research: `docs/dev/research/2026-12-security-brainstorm.md`.
- Read first: root `AGENTS.md`, then
- `docs/runbooks/README.md`
- `docs/runbooks/secrets-and-config.md`
- `docs/api/PUBLIC_API.md`
- `docs/api/PARTNER_TERMS.md`
- `apps/web/public/.well-known/security.txt`
- https://eur-lex.europa.eu/eli/reg/2016/679/oj (Art. 33, 34)

**Why this chunk exists:** `security.txt` points `Policy:` at the GitHub security policy, but there is no `SECURITY.md`. There is no security-incident runbook, no GDPR 72-hour breach path and no internal breach log. The privacy page does not disclose `visitDays` in localStorage or backup retention.

## Scope

- `.github/SECURITY.md`: how to report (matching `security.txt`), scope, expected response time.
- `docs/runbooks/security-incident.md`: leaked partner key (revoke, rotate), leaked server secret (rotation via `secrets-and-config.md`), compromised maintainer laptop, compromised CI runner, InSIS block or complaint, GDPR breach with a 72-hour ÚOOÚ decision path and an internal breach log (Art. 33(5)), lecturer takedown (partner notice per `PARTNER_TERMS.md`). Mark unknowns, such as a second responder, as owner TODOs.
- Link the runbook from `docs/runbooks/README.md`.
- Privacy pages (EN and CS): disclose `visitDays` in localStorage and how long backups keep data; flag the wording for owner approval.

## Out of scope

- Legal advice; terms changes.
- Code changes.
- Anything not listed above. If the work needs a file outside the list below, stop and ask.

## Files you expect to touch

State this list back before editing:

- `.github/SECURITY.md`
- `docs/runbooks/security-incident.md`
- `docs/runbooks/README.md`
- `apps/web/src/pages/docs/en/legal/privacy.md`
- `apps/web/src/pages/docs/cs/legal/privacy.md`

## Done when (show evidence for each)

- Formatting check passes on the files.
- All relative links resolve.
- Runbook marks owner TODOs explicitly.
- EN and CS privacy pages say the same thing.

## Tests

Do **not** write tests: root `AGENTS.md` says the owner writes them. Include these proposed tests in your final report so the owner can write them first if they choose:

- None (docs).

## Checks to run

- `pnpm exec prettier --check <changed files>`
- `check that every relative link you added resolves to an existing file`

Report each command and its result. If a check fails for a reason unrelated to this chunk, say so with the output; do not fix unrelated code.

## Flag

None.

## Finish

1. Apply the Doc-Review Rule and the AGENTS.md Update Rule from root `AGENTS.md` within the files listed above.
2. Stage explicit paths only (no `git add -A`).
3. One commit, conventional format: `docs: add security policy, incident runbook and privacy disclosures`. Add a body with the why and any one-time effects. End the message with the co-author trailer your session specifies.
4. **Do not push, merge or open a pull request.**
5. Final report: files changed, evidence for each Done item, check results, proposed tests, owner follow-ups.
