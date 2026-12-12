# Repository scripts

The [`scripts/`](../../scripts/) directory holds repository-specific utilities (Bash and Node). Deployment code lives in [`deployment/`](../../deployment/).

| Script                  | Purpose                                                                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migration-lint.mjs`    | CI: fail when a new migration drops, renames or modifies anything                                                                                   |
| `check-conventions.mjs` | `pnpm conventions`: typography, record ids, mojibake, TSDoc on package exports and Markdown links, see [conventions](../engineering/CONVENTIONS.md) |
| `ensure-gh.sh`          | CI: puts a pinned, checksum-verified GitHub CLI on PATH for jobs that call `gh` on the self-hosted runner, which has none                           |

For app, monitoring and ingress deployment see the [deployment runbooks](../runbooks/deploy-and-release.md). Host-wide Docker and Traefik maintenance belongs to the separate Infrastructure repository.
