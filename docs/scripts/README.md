# Repository scripts

The [`scripts/`](../../scripts/) directory holds repository-specific utilities (Bash and Node). Deployment code lives in [`deployment/`](../../deployment/).

| Script                  | Purpose                                                                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clone-db.sh`           | Copy the MySQL database between the dev and prod stacks on this VPS                                                                                 |
| `migration-lint.mjs`    | CI: fail when a new migration drops, renames or modifies anything                                                                                   |
| `check-conventions.mjs` | `pnpm conventions`: typography, record ids, mojibake, TSDoc on package exports and Markdown links, see [conventions](../engineering/CONVENTIONS.md) |

For app, monitoring and ingress deployment see the [deployment runbooks](../runbooks/deploy-and-release.md). Host-wide Docker and Traefik maintenance belongs to the separate Infrastructure repository.
