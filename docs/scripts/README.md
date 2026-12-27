# Repository scripts

The [`scripts/`](../../scripts/) directory holds repository-specific utilities (Bash and Node). Deployment code lives in [`deployment/`](../../deployment/).

| Script                  | Purpose                                                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migration-lint.mjs`    | CI: fail when a new migration removes or changes anything                                                                                                                       |
| `check-conventions.mjs` | `pnpm conventions`: typography, record ids, mojibake, TSDoc on package exports and Markdown links, see [conventions](../engineering/CONVENTIONS.md)                             |
| `test-db.mjs`           | `pnpm test:db`: runs the database tests, or any command, against a throwaway MySQL and Redis, see [database](../api/DATABASE.md)                                                |
| `restore-rehearsal.mjs` | `pnpm rehearse:restore`: backs up, destroys and restores throwaway servers, see [backups](../runbooks/backups.md#rehearsal)                                                     |
| `smoke-bundles.mjs`     | `pnpm smoke`: the built api, scraper and mcp find every package they import                                                                                                     |
| `prodlike.sh`           | A copy of production on this computer: `bash scripts/prodlike.sh build api web mcp`, then `up <name> <slot 0-9> <dump.sql>` prints its address; `down <name> <slot>` removes it |
| `registration-day.mjs`  | Load of a registration day against such a copy. It refuses any address that is not local                                                                                        |
| `ensure-gh.sh`          | CI: puts a pinned, checksum-verified GitHub CLI on PATH for jobs that call `gh` on the self-hosted runner, which has none                                                       |

For app and observability deployment see the [deployment runbooks](../runbooks/deploy-and-release.md). Host-wide Docker and Traefik maintenance belongs to the separate Infrastructure repository.
