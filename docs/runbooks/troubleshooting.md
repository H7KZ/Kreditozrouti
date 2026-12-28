# Troubleshooting

Use this when a deploy, a route, monitoring or a backup misbehaves. Find the symptom, read the cause, apply the fix. Commands
run on the VPS as the deploy user unless stated, those with `deployment/toolkit` from a
[checkout on the server](rollback-and-recovery.md#a-checkout-on-the-server). Do not print `.env` files or secrets into shared logs.

## First look

```bash
deployment/toolkit doctor                                   # host and repository health
docker ps --filter label=com.docker.compose.project=kreditozrouti --format '{{.Names}} {{.Status}}'
docker logs --tail 100 kreditozrouti-api-1
docker stats --no-stream
docker system df
journalctl -u 'toolkit-kreditozrouti-*' -n 100 --no-pager   # as root: boot recovery, backups, jobs
```

Compose services are found by label (`com.docker.compose.project`, `com.docker.compose.service`); container names are not
fixed. The project name is `kreditozrouti`; Traefik is `global` and the observability stack `observability` (both Infrastructure's).

## Deploy and workflows

| Symptom (run log or message)                                           | Cause                                                                                                                                               | Fix                                                                                                                          |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `shared external network missing; provision its owner first`           | `public-network` does not exist: no ingress has run on this host                                                                                    | Deploy `traefik` of the Infrastructure repository first                                                                      |
| `trusted SSH fingerprint required`                                     | `SSH_HOST_FINGERPRINT` empty or malformed                                                                                                           | Set it to `SHA256:...` from `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub -E sha256`                                     |
| `Install the toolkit runner with: sudo deployment/toolkit install ...` | `/usr/local/libexec/toolkit-run-bundle` missing on the host                                                                                         | Bootstrap once: [Fresh server step 3](fresh-server.md#3-bootstrap-the-toolkit-once-per-server-vps-as-deploy-then-root)       |
| `host is not synced ... run the Host Sync workflow`                    | The control copy pins another toolkit, or a declared timer / the boot reconcile is disabled                                                         | Run **Host Sync**; Deploy runs it first, so read why it failed                                                               |
| Host Sync: `X is not set`                                              | A backup or alert secret is missing                                                                                                                 | Toolkit `scripts/setup-secrets.py --apply` ([Secrets and config](secrets-and-config.md#backups-and-alerts-repository-level)) |
| Host Sync fails in `backup setup`                                      | The first backup failed; the timer stays off and deploys are blocked                                                                                | As root, `journalctl -u toolkit-kreditozrouti-backup.service -n 200` on the VPS; fix, rerun Host Sync                        |
| `rolled back automatically to <id>`                                    | The candidate failed `up --wait` or a health URL; the previous release runs again                                                                   | Nothing to restore; read the logs and fix forward                                                                            |
| `Selected source has no deployment/toolkit; it predates toolkit 0.11`  | `ref` points at an old revision                                                                                                                     | Deploy a newer `ref`                                                                                                         |
| `missing <NAME>` from `render-env.sh`                                  | A required secret or variable is empty in that GitHub Environment                                                                                   | [Secrets and config](secrets-and-config.md)                                                                                  |
| `unsafe dotenv value for <NAME>`                                       | A secret contains `'`, a control character or a trailing backslash                                                                                  | Regenerate the value without those characters                                                                                |
| `release ID already exists; use activate or a new attempt`             | Re-run of an already staged snapshot (its version is its ID)                                                                                        | Activate that ID with **Rollback**                                                                                           |
| Health fails while the app is up                                       | Health is probed through the host's Traefik (`127.0.0.1:443`, real hostname, valid certificate required); no certificate yet, or the route is wrong | Verify on the host with `curl --resolve kreditozrouti.cz:443:127.0.0.1 https://kreditozrouti.cz/api/health`                  |
| Leftover `~/kreditozrouti/incoming/<env>/<run>-<attempt>/`             | A job was cancelled mid-transfer                                                                                                                    | Inspect, then delete the directory; it can contain registry credentials                                                      |

A container that logs `EROFS: read-only file system` wants to write a file: give it a `tmpfs` or a volume in the Compose file.

### A deploy fails on a data image mismatch

Snapshot deploys never replace the MySQL or Redis container when the resolved image differs from the running
one. Either the Compose pin changed (revert it or do the reviewed migration in
[Rollback and recovery](rollback-and-recovery.md#database-image-or-volume-problems)), or a floating tag moved. Third-party
images are pinned to exact versions for this reason.

## Routes and TLS

| Symptom                                      | Cause                                                                                           | Fix                                                                                                                                    |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 404 on one path, others work                 | The service's Traefik labels or network are wrong                                               | Check labels and that the container is on `public-network` (`docker inspect`); router names must match `kreditozrouti-<svc>-<PROJECT>` |
| 526 from Cloudflare                          | No valid origin certificate yet                                                                 | `docker logs traefik` for ACME errors; check the Cloudflare token (`CF_DNS_API_TOKEN`) and Full (strict) mode                          |
| `/ops/db` or `/ops/redis` returns 401 or 404 | `OPS_BASIC_AUTH` unset or malformed (htpasswd line), or Cloudflare Access does not cover `/ops` | Check the secret ([Secrets and config](secrets-and-config.md)); the container must be healthy and on `kreditozrouti-ops-network`       |

### The api answers 503

| Answer                                                  | Cause                                                   | Fix                                                                                          |
| ------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `/api/ready` says `mysql` or `redis` is `down`          | That store is away or full. The containers stay healthy | Its container and log. The api reconnects by itself, usually within seconds                  |
| `Too many students are searching right now`             | MySQL is at its limit                                   | `docker stats`; passes with the peak                                                         |
| `X-Response-Time` is missing, `Cache-Control: no-store` | The web server answered: no api container runs          | `docker logs --tail 100 kreditozrouti-api-1`; the api does not start without MySQL and Redis |
| `no available server`                                   | Traefik's own check failed for every replica            | The process does not answer `/serving` within 10 seconds; read its log, restart it           |

Ingress belongs to the Infrastructure repository. Public routes and DNS: [DNS and HTTPS](../setup/DNS.md).

## Alerts

An alert in Discord: [Alerts](alerts.md). [MySQL or Redis is down](data-stores-down.md), [InSIS refuses us](insis-refuses-us.md) and a
[security incident](security-incident.md) have pages of their own.

## Monitoring

If dashboards or alerts are missing, run **Deploy Observability** again and read its log (`install-bundle` names the file it refused),
then check on the host that `/srv/observability/projects/kreditozrouti/` holds the bundle, that the API and scraper are on
`observability-network` and carry the scrape labels, and that Grafana (`grafana.jankominek.com`) shows the folder `Kreditozrouti`. If
Faro or Umami data is missing, verify the browser's `VITE_*` settings and that `/faro/collect` and `/stats/stats.js` answer on the
app domain ([Secrets and config](secrets-and-config.md#web-runtime-settings)); both routers point at the shared stack's `faro` and
`umami` services, so a 404 there means Infrastructure's service names changed. What the stack collects: [Monitoring](../architecture/MONITORING.md).

## Backups and timers

| Symptom                           | Fix                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Healthchecks alert, no run        | `systemctl list-timers 'toolkit-kreditozrouti-*'`; timer off: run **Host Sync**                        |
| Run failed (also a Discord alert) | As root, `journalctl -u toolkit-kreditozrouti-backup.service -n 200`; the producer error is in the log |
| `check` says stale                | On the VPS it always does and raises a false alert: never run it there. Elsewhere: runs are failing    |

The full backup debugging table is in the [Toolkit backups guide](https://github.com/H7KZ/Toolkit/tree/main/docs/backups.md#debug).

## Verify

The symptom is gone, `deployment/toolkit doctor` has no `fail` lines, and the public health URLs return 200.
