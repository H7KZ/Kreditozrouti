# Scripts - AGENTS.md

> Full reference: [docs/scripts/](../docs/scripts/README.md)

Host setup and upkeep (Docker install, bootstrap, maintenance, swap) belong to the **Infrastructure** repository
(`deployment/host/`) and the pinned toolkit, never to this one.

---

## Scripts

| Script                  | Purpose                                                                                                                                                                                                              | Requires Root |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `migration-lint.mjs`    | CI: fails when a new migration removes or changes something outside `down()` (migrations only add; rollback-safe)                                                                                                    | No            |
| `check-conventions.mjs` | Typography, record ids, mojibake, TSDoc on package exports and Markdown links; see [conventions](../docs/engineering/CONVENTIONS.md)                                                                                 | No            |
| `smoke-bundles.mjs`     | After the build (`pnpm smoke`, part of `pnpm verify`): every bare import in the api, scraper and mcp output must resolve and load as Node does in the container                                                      | No            |
| `test-db.mjs`           | `pnpm test:db`: runs `src/Tests/db` of the api and the scraper, or any command, against a throwaway MySQL and Redis from `docker-compose.testdb.yml`, and removes them                                               | No            |
| `restore-rehearsal.mjs` | `pnpm rehearse:restore`: backup and restore with `deployment/backup/*.sh` on throwaway servers; run after changing those scripts                                                                                     | No            |
| `prodlike.sh`           | Production images and Compose settings under a project name and port of its own, with a database dump and without the scraper: `build`, `up <name> <slot> <dump>`, `compose <name> <slot> ...`, `down <name> <slot>` | No            |
| `registration-day.mjs`  | Load of a registration day against a local address: students a second who open the site, filter, optimize and share                                                                                                  | No            |
| `ensure-gh.sh`          | CI: puts a pinned, checksum-verified GitHub CLI on PATH when the runner has none (the self-hosted runner)                                                                                                            | No            |

---

## Critical Invariants

**Every script is standalone.** No sourcing of sibling files and no shared `lib.sh`. Copy the four log helpers into the script, prefixed with `SCRIPT_NAME`:

```bash
log() { echo "[$SCRIPT_NAME] $*"; }
log_success() { echo "[$SCRIPT_NAME] OK: $*"; }
log_warning() { echo "[$SCRIPT_NAME] WARNING: $*" >&2; }
log_error() { echo "[$SCRIPT_NAME] ERROR: $*" >&2; }
```

**Every shell script must pass `shellcheck -x -P SCRIPTDIR`** (CI, `_verify.yml`). Declare and assign separately so
`set -e` sees command failures (SC2155).
