# Deploy and release

Use this to ship code to the VPS, to stage a release without activating it, or to understand what each workflow does.
Everything runs from the GitHub **Actions** tab ([where the jobs run](#runners)) and connects by SSH. A first deployment on a
clean server starts at [Fresh server](fresh-server.md). Undoing a release: [Rollback and recovery](rollback-and-recovery.md).

## Workflows

| Workflow             | File                                       | Trigger                                            | Does                                                                                                                                                       |
| -------------------- | ------------------------------------------ | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verify Code          | `verify.yml`                               | pull request, manual, call                         | Lint, boundaries, tests, type-check, builds, migration lint, workflow policy, observability bundle, toolkit pin; on pull requests also a dependency review |
| Deploy               | `deploy.yml`                               | manual                                             | Resolve source and images, verify, build, Host Sync, deploy a complete production release                                                                  |
| Host Sync            | `host-sync.yml`                            | push to `main` (toolkit files), manual, call       | Install the pinned toolkit, units and `/etc/toolkit/kreditozrouti.env` on the VPS ([below](#host-sync))                                                    |
| Deploy Observability | `deploy-observability.yml`                 | push to `main` (bundle files), manual              | Validate and install `deployment/observability` into the shared stack (Infrastructure)                                                                     |
| Rollback             | `rollback.yml`                             | manual                                             | Restore, activate or reconcile a saved snapshot of any environment                                                                                         |
| Backup Verify        | `backup-verify.yml`                        | daily and weekly, manual                           | Off-VPS proof that backups are fresh and restore                                                                                                           |
| Cleanup Registry     | `registry-cleanup.yml`                     | weekly, manual (dry run)                           | Prune old GHCR image versions; digests retained on the VPS are protected                                                                                   |
| Test Database        | `test-database.yml`                        | pull request (what it covers), manual              | `pnpm test:db`: tests on a real MySQL and Redis; does not gate a deploy                                                                                    |
| Test Browser         | `test-browser.yml`                         | pull request (what the site is built from), manual | The journeys of a student in a browser (`e2e/`); does not gate a deploy                                                                                    |
| Test Images          | `test-images.yml`                          | pull request (what goes into an image), manual     | Builds the four images without pushing them; does not gate a deploy                                                                                        |
| CodeQL               | `codeql.yml`                               | pull request, push to `main`, weekly, manual       | Security analysis of the TypeScript code and the workflows; results in the Security tab                                                                    |
| (reusable)           | `_build.yml`, `_deploy.yml`, `_verify.yml` | `workflow_call`                                    | One image build; one complete environment deploy; the verification steps                                                                                   |

Each deploying workflow runs `bash deployment/toolkit verify` before it opens an SSH connection, and deploys of one
environment queue behind each other (`deploy-<environment>` concurrency group, never cancelled). Deploy, Host Sync and
Rollback post to `ALERT_DISCORD_WEBHOOK_URL` when they fail.

Environments (GitHub Environments and toolkit release targets): `production` only. There is no
deployed development environment; test changes locally ([Local development](../engineering/SETUP.md)).
Compose project: `kreditozrouti`. Ingress and observability are the Infrastructure repository's: [Monitoring](../architecture/MONITORING.md).

### Runners

`_runner.yml` picks the runner for most workflows: our self-hosted one (labels `self-hosted, Linux, X64, hetzner`; a separate
server, not the VPS; [setup](https://github.com/H7KZ/Infrastructure/tree/main/runners)) when it is online and idle, else a
GitHub-hosted one.

- **Pull requests always run GitHub-hosted** ([ADR 0010](../adr/0010-pull-requests-run-on-github-hosted-runners.md)), also ours and Dependabot's: unmerged code must not reach a machine that later
  handles deployments. Only `push`, `workflow_dispatch` and `schedule` may use the self-hosted runner.
- Backup Verify, Rollback and CodeQL always run GitHub-hosted.
- `.github/workflow-policy.py` checks this in CI by running the picker for every kind of event, together with pinned actions,
  time limits, permissions and checkouts that keep no token.

Runs of outside contributors start after an approval on GitHub: read their changes under `.github/` first. Dispatching **Deploy** with a `ref` of
somebody else's pull request runs their code with our secrets; merge first.

## Deploy the app

Production is never automatic: merging to `main` deploys nothing. Dispatch **Deploy** (`deploy.yml`):

| Input       | Values (default first)       | Meaning                                                                                                     |
| ----------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `ref`       | empty                        | Branch, tag or SHA. Empty = the workflow ref. Resolved once to a full SHA                                   |
| `operation` | `deploy`, `stage`            | `deploy` activates after health; `stage` saves an immutable snapshot without applying it                    |
| `mode`      | `reuse`, `build`, `existing` | Where images come from (below)                                                                              |
| `image_tag` | empty                        | `reuse` and `existing` only: tag to look up (default `production-<sourceSHA>`)                              |
| `digests`   | empty                        | `existing` only: complete JSON map of `api`, `web`, `scraper`, `mcp` to `sha256:` digests, instead of a tag |
| `verify`    | `true`                       | Run the full verification on the selected source first                                                      |
| `no_cache`  | `false`                      | Disable the Docker build cache                                                                              |

### Modes

- `reuse` - use existing images tagged for that source, build only the missing ones.
- `build` - rebuild all four images.
- `existing` - every image must already exist (by tag or by `digests`); nothing is built. Use it to redeploy exactly
  the digests of an earlier release.

Typical flows:

```text
Release main                       -> Deploy: ref=main
Production from a hotfix branch    -> Deploy: ref=<branch>, mode=reuse
Prepare, switch later              -> Deploy: operation=stage, then Rollback: operation=activate, release_id=<id>
```

### Stage and activate

`operation=stage` verifies the source, pins every image to a digest and saves the snapshot under its release version
without touching running containers. Activate it later with **Rollback**
(`operation=activate`, that `release_id`). The release ID is printed in the run summary.

## Host Sync

`host-sync.yml` keeps the VPS in line with this repository's toolkit integration: it packs the pinned toolkit, `toolkit.conf`
and `deployment/backup/`, renders `/etc/toolkit/kreditozrouti.env` from GitHub secrets (`BACKUP_BUCKET` variable,
`BACKUP_B2_KEY_ID`, `BACKUP_B2_KEY`, `BACKUP_AGE_RECIPIENT`, `HC_PING_KEY`, `ALERT_DISCORD_WEBHOOK_URL`) and runs
`deployment/toolkit install --env-file` on the host, then `doctor`. Install refreshes `/opt/toolkit/kreditozrouti`, enables
the declared units (boot reconcile, backup timer after one successful backup) and removes undeclared ones. It runs as the
first job of every Deploy, on every push to `main` that touches the pin, `toolkit.conf` or `deployment/backup/`, and by hand
(`gh workflow run host-sync.yml`). The toolkit refuses a deploy on an unsynced host (`host is not synced`); rollback never
needs it.

## Deploy observability

**Deploy Observability** ships this repository's bundle (`deployment/observability`: scrape jobs, Prometheus and Loki rules, promtool tests,
Grafana dashboards) into the shared stack. It runs on every push to `main` that changes the bundle, and by hand
(`gh workflow run deploy-observability.yml -f ref=<ref>`). It validates the bundle (`validate.sh`, needs Docker), copies one
tarball to `~/kreditozrouti/incoming/observability/<run>/` and runs
`sudo /opt/observability/bin/install-bundle kreditozrouti <tarball>` over SSH. The installer belongs to the Infrastructure
repository: it replaces `/srv/observability/projects/kreditozrouti/`, validates and reloads Prometheus, Loki and Grafana, and
refuses a bad bundle (the previous one stays). The deploy user must be allowed to run exactly that command with sudo.
Validate changes first with `bash deployment/observability/validate.sh`. What the stack collects: [Monitoring](../architecture/MONITORING.md).

## Transport and snapshots

`_deploy.yml` checks out the selected source, renders the environment's dotenv from GitHub secrets
(`deployment/render-env.sh`), packages the deployment directory (`deployment/package-release.py`), uploads it with a
private registry login to `~/kreditozrouti/incoming/<environment>/<run>-<attempt>/` and runs the **deployed revision's**
pinned `deployment/toolkit` on the VPS. Each run removes only its own incoming directory; look for leftovers after
interrupted runs. Toolkit holds one repository lock for all environments, backups and jobs, saves immutable snapshots
under `~/kreditozrouti/versions/<environment>/`, and moves `current` and `previous` only after health. Mechanics:
[Toolkit consumer guide](https://github.com/H7KZ/Toolkit/tree/main/docs/consumers.md) and the
[release contract](https://github.com/H7KZ/Toolkit/tree/main/toolkit/contracts/deployment-release-v1.md).

Facts specific to this repository:

- Compose files per environment are `deployment/<environment>/networks.yml`, `volumes.yml` and
  `docker-compose.<environment>.yml`. Only that directory and `toolkit.lock` enter the archive.
- Application images must be complete: all four digests, always together. Third-party images are pinned to digests at
  staging. A changed MySQL, Redis or PostgreSQL image fails the deploy until a reviewed data upgrade
  ([Troubleshooting](troubleshooting.md#a-deploy-fails-on-a-data-image-mismatch)).
- Dotenv values are literal single-quoted: `$`, `#` and backticks stay literal. A single quote, control character or
  trailing backslash in any secret fails the deploy without printing it.
- Health: production needs three consecutive `2xx` from `/`, `/api/health` and `/mcp/health`, probed
  through the host's own Traefik (`127.0.0.1:443` with the real hostname), so a release qualifies before DNS points at the
  host. The api starts listening only after it has reached MySQL and Redis,
  so a release that cannot reach them never becomes healthy; its healthcheck (`/serving`) asks only the process afterwards. When the gate fails the toolkit re-applies `current`
  and the run fails with `rolled back automatically`. Ingress is Infrastructure's.
- `api`, `web` and `scraper` run two replicas, replaced start-first when their image changes; `mcp`, MySQL and Redis are single. A stopping
  api or web replica leaves the router first and loses no request ([ADR 0011](../adr/0011-readiness-without-the-stores.md));
  `/mcp` answers with 502 or 503 for about five seconds.
  Both versions run for a while, and Traefik drops a service that two containers define differently. A change of the
  `traefik.http.services` or middleware labels of the api or the web therefore needs a new number in their name
  (`kreditozrouti-api-v2-...`, `kreditozrouti-web-v2-...`).
  With an unchanged image and a changed setting both replicas are recreated at once: about ten seconds of errors.
- A deploy never recreates MySQL or Redis. A changed setting or password of theirs needs the steps in
  [Secrets and config](secrets-and-config.md#rotating-the-redis-password).
- The application containers have no capabilities, cannot gain privileges, and (all but `web`) have a read-only file system with
  a small `/tmp`. An app that must write a file needs a volume or a `tmpfs` in the Compose file.
- Images of the newest three snapshots plus `current` and `previous` stay on the host; a rollback pulls nothing.
- Migrations are expand-only: `scripts/migration-lint.mjs` (CI) rejects a new migration that drops, renames or modifies.
  A production deploy over a running release takes a backup first.

## Images and tags

`_build.yml` pushes each service to `ghcr.io/<owner>/<repo>/<service>` tagged with the **release version** (CalVer
`YYYY.MM.DD-<run number>`, also `APP_VERSION` and the OCI version label), the full SHA, an `<environment>-<fullSHA>` tag and a
floating `latest`. Deploys reference `name:version@sha256:digest`: `docker ps` shows the version,
Docker resolves the digest. The version is also the release ID (a rerun attempt appends `.<attempt>`). Builds never run on the VPS and use the GitHub token only.

Every image carries its build provenance and a list of its packages, and a signed statement which commit and workflow built it:

```bash
gh attestation verify oci://ghcr.io/h7kz/kreditozrouti/api@sha256:<digest> --repo H7KZ/Kreditozrouti
```

The deploy itself does not check the signature; it uses the digests that the same run has built or looked up.

After a successful production `deploy`, job `release` tags the source commit `v<version>` and publishes a GitHub Release whose
notes `deployment/release-notes.py` groups from the Conventional Commits since the previous `v*` tag (only that job has
`contents: write`). Jobs that call `gh` (this one and Cleanup Registry) run
`scripts/ensure-gh.sh` first, for a self-hosted runner without the GitHub CLI. A staged release activated later through Rollback gets no tag. `/api/health` and `/mcp/health` reports the running version and commit.

**Cleanup Registry** keeps the newest `keep_newest` (6) tagged versions, anything younger than `min_age_days` (7), floating
tags and untagged manifests, every digest in `protected_digests`, and every digest a snapshot retained on the VPS
references (read over SSH; if that read fails nothing is deleted). Scheduled runs delete; a manual run is a dry run unless
`dry_run` is unticked.

## Verify

After any deploy:

```bash
curl -fsS https://kreditozrouti.cz/api/health     # local
curl -fsS https://kreditozrouti.cz/mcp/health
docker ps --filter label=com.docker.compose.project=kreditozrouti   # VPS as deploy
ls -l ~/kreditozrouti/versions/production/current                    # points at the new release, e.g. 2026.10.25-87
```

The run summary of **Deploy** names the snapshot.

A release that raises `COURSE_EXTRACTOR_VERSION` corrects a stored course when it is scraped the next time, and the nightly scrape
runs only near a registration or an enrolment. Outside those weeks the courses keep what the older version read until then. To
correct a semester at once, start its catalog with the [operator command](../api/ENDPOINTS.md#operator-routes): about 4,400
requests to InSIS, 18 minutes, at night and not more than once.
