# Deployment instructions

For workflow, snapshot, rollback, monitoring, recovery or retention changes, read
[deploy and release](../docs/runbooks/deploy-and-release.md) and the [rollback runbook](../docs/runbooks/rollback-and-recovery.md). Toolkit owns deployment mutations and repository-wide locks;
Releases, boot recovery, backups and jobs run only through the pinned `deployment/toolkit`, declared in `toolkit.conf`. Keep full environment releases. Production is the only app target
(there is no deployed development environment) and manual dispatch accepts any source ref. Resolve source once for
verify/build/deploy. Deploy/restore writes queue per target. Secrets live in private runtime outside immutable source; hooks consume
exported values. Registry and release cleanup remain deferred until recovery references are protected.

- Never hand-edit `toolkit`, `toolkit.lock` or `vendor/toolkit/`; `npm run vendor` in the Toolkit repository regenerates them and
  `bash deployment/toolkit verify` (run by CI) rejects edited copies. Never call a toolkit installed on the server; the exception is the control copy `/opt/toolkit/kreditozrouti` as root, when there is no checkout to use ([recovery](../docs/runbooks/rollback-and-recovery.md#a-checkout-on-the-server)).
- Scheduled scripts are `JOBS` in `toolkit.conf`, backups are `BACKUP_COMPONENTS`/`BACKUP_AT`; do not add unit files, installers or `libexec` targets.
- The only Compose project is `kreditozrouti` (toolkit target `production`). Ingress (Traefik, `public-network`) and the observability
  stack (`observability-network`, Prometheus, Loki, Alloy, Grafana at `grafana.jankominek.com`, Umami at `umami.jankominek.com`) belong to
  the Infrastructure repository. Never add either back here. The bundle in `deployment/observability/` is installed by the
  **Deploy Observability** workflow through `/opt/observability/bin/install-bundle`.
- Toolkit creates only `kreditozrouti-*` networks and volumes. Anything else external (`public-network`, `traefik-*`, `crowdsec-*`) is created by the owning stack's `prepare.sh`, never by hand. State stays in named external volumes.
- Pull requests never run on the self-hosted runner; `python3 .github/workflow-policy.py` checks that and the pins, limits and permissions of every workflow.
- Keep the restrictions of the application containers (`x-least-privilege`) the same in the production and prodlike Compose files. No password in a `command`: it shows in the process list.
- Workflows follow the repository standard (2-space YAML, SHA-pinned actions with `# vX.Y.Z`, fixed dispatch inputs, `timeout-minutes`); Dependabot keeps pins current. `npm run check:consumers` in the Toolkit repository verifies them.
- Adminer (`/ops/db`) and RedisInsight (`/ops/redis`) run in the production project behind Cloudflare Access plus Traefik basicAuth (`OPS_BASIC_AUTH`). Adminer offers only this project's `mysql`. Both sit on `kreditozrouti-ops-network`, never `public-network`. Never publish root credentials; never route an `/ops` path without the basicAuth middleware.
- Prebuilt application images require complete digest mappings; all dependency/profile images
  are pinned by toolkit at staging. Data image changes require explicit migration.
- Redaction before storage is the shared Alloy's job (Infrastructure); Prometheus/Loki files in `deployment/observability` own this project's alerts, every rule selecting `project="kreditozrouti"`. A new alert needs a firing and a silent test and a section in [Alerts](../docs/runbooks/alerts.md) (`validate.sh` checks). Keep the
  `prometheus.io/scrape` / `prometheus.io/port` labels and `observability-network` on containers that expose metrics.
- A deploy never recreates MySQL or Redis, so a change of their Compose blocks waits until the container is [replaced by hand](../docs/runbooks/secrets-and-config.md#rotating-the-redis-password). Do not flag their existing networks `x-toolkit-internal`: until they are recreated as internal ones, the toolkit refuses every deploy.
- MySQL is on the 9.7 LTS line with its own volume (`kreditozrouti-mysql-lts-volume-prod`); a data directory from another series cannot be opened. Moves go through [`production/mysql-lts-move.sh`](production/mysql-lts-move.sh) ([runbook](../docs/runbooks/mysql-lts-move.md)).
- Shell scripts source the vendored `vendor/toolkit/log.sh` for logging.
- Host Sync (`host-sync.yml`) installs and enables what `toolkit.conf` declares; only a fresh server's first install is manual.
  Web and api run two replicas (no `container_name`); Traefik also asks each of their replicas at `/serving`, which must never depend on MySQL or Redis ([ADR 0011](../docs/adr/0011-readiness-without-the-stores.md)); after a change of their service or middleware labels raise the number in the label names, because Traefik drops a service that two containers define differently; mcp stays single, because its limits, the turns of its solver and its sign-in codes are in memory; its `/health` says only that the process runs, and `DataStoreDown` reports a lost database. Migrations are
  expand-only (`scripts/migration-lint.mjs`). New source is not evidence of a live deployment.
- Restores go through `backup/restore.sh` (MySQL as a whole, from Redis only the share and calendar links); after changing it or `backup/components.sh` run `pnpm rehearse:restore`. Redis uses AOF/noeviction and ignores an RDB file put into its volume. See [backups](../docs/runbooks/backups.md).
- Data migrations (naming, MySQL series) need a reviewed owner procedure under the toolkit lock; see [rollback and recovery](../docs/runbooks/rollback-and-recovery.md#database-image-or-volume-problems).
