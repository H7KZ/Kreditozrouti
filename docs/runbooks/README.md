# Runbooks

Step-by-step operating procedures. Each starts with when to use it and ends with how to verify. Toolkit mechanics (locks,
snapshots, units) are in the [Toolkit docs](https://github.com/H7KZ/Toolkit/tree/main/docs); the shared rules every
repository follows are the [repository standard](https://github.com/H7KZ/Toolkit/blob/main/docs/standard.md).

| Runbook                                           | Use it to                                                                                                                                  |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| [Fresh server](fresh-server.md)                   | Take a clean Ubuntu VPS to a running system (Infrastructure's ingress and observability), restore data, cut over, decommission the old VPS |
| [Deploy and release](deploy-and-release.md)       | Ship code: workflows, inputs, stage and activate, observability                                                                            |
| [Rollback and recovery](rollback-and-recovery.md) | Roll back a release, reconcile after a reboot, recover from data loss                                                                      |
| [Backups](backups.md)                             | Set up, verify, drill and restore the encrypted B2 backups                                                                                 |
| [Add a service](add-a-service.md)                 | Add a container service, a setting or an environment                                                                                       |
| [Secrets and config](secrets-and-config.md)       | Find, set and rotate every GitHub secret, variable and web setting                                                                         |
| [Split to own server](split-to-own-server.md)     | Move to a dedicated server (Infrastructure's stacks first)                                                                                 |
| [MySQL LTS move](mysql-lts-move.md)               | Move MySQL from the 26.x line to 9.7 LTS: rehearse, cut over, roll back                                                                    |
| [Dependency updates](dependency-updates.md)       | Understand Dependabot here, review a bump, handle a major, move the toolkit pin                                                            |
| [Alerts](alerts.md)                               | Know what an alert in Discord means and what to do                                                                                         |
| [MySQL or Redis is down](data-stores-down.md)     | Tell which one it is, bring it back, free a full Redis                                                                                     |
| [InSIS refuses us](insis-refuses-us.md)           | Stop asking, find the reason, agree with the school                                                                                        |
| [Security incident](security-incident.md)         | First hour, evidence, each leaked secret, whom to tell                                                                                     |
| [Troubleshooting](troubleshooting.md)             | Symptom, cause, fix                                                                                                                        |
