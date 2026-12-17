# deployment/

Everything that deploys Kreditozrouti to a VPS. The procedures are in [docs/runbooks](../docs/runbooks/README.md); this file
only maps the directory.

| Path                                                                            | What                                                                                                                                  |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `toolkit`, `toolkit.lock`, `vendor/toolkit/`                                    | The pinned toolkit release. Managed: never edit; repin from a Toolkit checkout (`npm run repin`)                                      |
| `toolkit.conf`                                                                  | Our integration: release targets, backup schedule, jobs, commented host-wide singletons                                               |
| `production/`                                                                   | Compose model of the application environment (`networks.yml`, `volumes.yml`, `docker-compose.production.yml`) and `mysql-lts-move.sh` |
| `observability/`                                                                | Bundle for the shared observability stack (Infrastructure): Prometheus and Loki rules, tests, dashboards, `validate.sh`               |
| `backup/components.sh`                                                          | What the toolkit backs up and how it drills it                                                                                        |
| `render-env.sh`, `package-release.py`, `resolve-release.py`, `release-notes.py` | CI helpers: dotenv rendering, release archive and manifest, source and image resolution, GitHub Release notes                         |

Read first: [Deploy and release](../docs/runbooks/deploy-and-release.md), [Rollback and recovery](../docs/runbooks/rollback-and-recovery.md),
[Fresh server](../docs/runbooks/fresh-server.md). Toolkit mechanics: [consumer guide](https://github.com/H7KZ/Toolkit/tree/main/docs/consumers.md),
[host guide](https://github.com/H7KZ/Toolkit/tree/main/docs/host.md), [commands](https://github.com/H7KZ/Toolkit/tree/main/docs/commands.md).

Observability is the shared stack in the Infrastructure repository; this directory ships the bundle ([Monitoring](../docs/architecture/MONITORING.md)).
No host deployment, migration or timer activation is implied by repository checks.
