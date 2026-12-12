# Repository scripts

The [`scripts/`](../../scripts/) directory holds repository-specific Bash utilities. Deployment code lives in [`deployment/`](../../deployment/).

| Script               | Purpose                                                           |
| -------------------- | ----------------------------------------------------------------- |
| `migration-lint.mjs` | CI: fail when a new migration drops, renames or modifies anything |

For app, monitoring and ingress deployment see the [deployment runbooks](../runbooks/deploy-and-release.md). Host-wide Docker and Traefik maintenance belongs to the separate Infrastructure repository.
