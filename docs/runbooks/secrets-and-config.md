# Secrets and config

Use this to find where a setting lives, to set up a new GitHub Environment, or to rotate a credential. Names only: never
commit or paste values. `.github/workflows/_deploy.yml` (the `Build private incoming packet` step) is the exact mapping from
GitHub to the application; `deployment/render-env.sh` turns it into the dotenv a release carries.

GitHub Environment: `production`. A repository-level secret is visible to every
environment; an environment-level one overrides it. Use repository level for the connection, backup and alert secrets and
environment level for everything else.

## Connection (repository level)

| Name                   | Kind     | What                                                                                                                                              |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SSH_HOST`             | secret   | VPS address                                                                                                                                       |
| `SSH_PORT`             | secret   | SSH port                                                                                                                                          |
| `SSH_PRIVATE_KEY`      | secret   | Private key of the deploy user. Root-equivalent: treat it that way                                                                                |
| `SSH_HOST_FINGERPRINT` | secret   | `SHA256:...` of the host key (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub -E sha256`). Required: the workflow refuses to connect without it |
| `SSH_USER`             | variable | Deploy user name (normally `deploy`)                                                                                                              |

## Application (`production`)

| Name                                                                                 | Kind             | What                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------ | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROJECT`                                                                            | variable         | Route suffix of the Traefik routers (`prod`). Must not collide with another stack on the host                                                                                                                                                                           |
| `DOMAIN`                                                                             | variable         | Public host (`kreditozrouti.cz`). Also used for the health checks                                                                                                                                                                                                       |
| `MYSQL_USER`, `MYSQL_DATABASE`, `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `MYSQL_URI` | secrets          | MySQL setup and the application connection string. `MYSQL_URI` must match the others                                                                                                                                                                                    |
| `REDIS_PASSWORD`, `REDIS_URI`                                                        | secrets          | Redis password and connection string                                                                                                                                                                                                                                    |
| `API_SESSION_SECRET`, `API_COMMAND_TOKEN`, `MCP_JWT_SECRET`                          | secrets          | Application authentication. Rotating them logs users out / invalidates tokens                                                                                                                                                                                           |
| `GOOGLE_USER`, `GOOGLE_APP_PASSWORD`                                                 | secrets          | Optional Gmail SMTP. [Setup](../setup/GMAIL.md)                                                                                                                                                                                                                         |
| `API_STUDOLOG_KEY`                                                                   | secret           | Optional Studolog partner key, server-side only. Empty hides the course ratings                                                                                                                                                                                         |
| `DISCORD_BUG_WEBHOOK_URL`                                                            | secret           | Optional Discord webhook of `#kreditozrouti-bugs`, server-side only. Receives the bug reports of the web app. Empty turns delivery off                                                                                                                                  |
| `UMAMI_WEBSITE_ID`, `UMAMI_SRC`                                                      | secret, variable | Optional web analytics, baked into the web container's runtime config. `UMAMI_SRC` is the same-origin tracker path (`/stats/stats.js`); the website lives in the shared Umami at `umami.jankominek.com`                                                                 |
| `OPS_BASIC_AUTH`                                                                     | secret           | Required. htpasswd line(s) (`htpasswd -nbB user password`, comma separated for several users) for the Traefik basicAuth in front of `/ops/db` (Adminer) and `/ops/redis` (RedisInsight). Cloudflare Access on `kreditozrouti.cz/ops` is the first gate, this the second |

Generate secrets with `openssl rand -base64 32`. Dotenv values are written literally (single-quoted): `$`, `#` and
backticks are fine, but a single quote, a control character or a trailing backslash in a value fails the deploy without
printing it.

Settings that must survive a restore unchanged: `MYSQL_*` only matter for the new empty database being created, and a
restore loads the dump over it, so new values are fine as long as `MYSQL_URI` matches. `REDIS_PASSWORD` can change freely.

## Observability

No secrets here: Grafana, Umami, Alertmanager and the Discord webhooks belong to the Infrastructure repository. **Deploy Observability**
uses only the connection secrets above and, optionally, `ALERT_DISCORD_WEBHOOK_URL`.

## Backups and alerts (repository level)

Set for every repository at once by the Toolkit's `python3 scripts/setup-secrets.py --apply` (laptop); never by hand.

| Name                                              | Kind     | What                                                                                |
| ------------------------------------------------- | -------- | ----------------------------------------------------------------------------------- |
| `BACKUP_BUCKET`                                   | variable | The host's bucket, shared by every repository (objects under `kreditozrouti/`)      |
| `BACKUP_B2_KEY_ID`, `BACKUP_B2_KEY`               | secrets  | Writer key (`listBuckets,writeFiles`), rendered onto the VPS only                   |
| `BACKUP_B2_READER_KEY_ID`, `BACKUP_B2_READER_KEY` | secrets  | Reader key for **Backup Verify**                                                    |
| `BACKUP_AGE_RECIPIENT`                            | secret   | age public key (`age1...`); the VPS encrypts with it                                |
| `BACKUP_AGE_IDENTITY`                             | secret   | age private key contents, for the drill. Never on the VPS                           |
| `HC_PING_KEY`                                     | secret   | Healthchecks ping key: `kreditozrouti-backup`, `-backup-freshness`, `-backup-drill` |
| `ALERT_DISCORD_WEBHOOK_URL`                       | secret   | Failed deploys, rollbacks, Host Sync and failed toolkit units on the VPS            |

Host Sync renders the writer key, the age recipient, `HC_PING_KEY` and `ALERT_DISCORD_WEBHOOK_URL` into
`/etc/toolkit/kreditozrouti.env` (root, 0600); never edit it by hand.

## Recovery kit (offline)

Keep outside GitHub and the VPS: the age identity, B2 admin/writer/reader keys, Healthchecks keys, Cloudflare token, the
current values of `MYSQL_ROOT_PASSWORD`, `API_SESSION_SECRET`, `API_COMMAND_TOKEN`, `MCP_JWT_SECRET`, and the
`OPS_BASIC_AUTH` source password.

## Rotating a secret

1. Change it in GitHub (environment level wins over repository level). Backup and alert values: edit the Toolkit's
   `scripts/.setup-secrets.env`, rerun `setup-secrets.py --apply`, then **Host Sync**.
2. Dispatch **Deploy** for that environment. Rollback restores the
   _saved_ values, so it never picks up a rotation.
3. SSH keys: add the new public key to the deploy user first, switch `SSH_PRIVATE_KEY`, then remove the old key.

## Web runtime settings

Vite bundles environment values at build time, so one web image serves every environment: the web Dockerfile embeds
placeholders for `VITE_API_URL`, `VITE_FARO_COLLECTOR_URL`, `VITE_APP_VERSION`, `VITE_APP_ENV`, `VITE_UMAMI_WEBSITE_ID` and
`VITE_UMAMI_SRC`, and [`docker-entrypoint.sh`](../../apps/web/docker-entrypoint.sh) replaces them from the container
environment at start. Every such variable must also be in `build.env` of the root [`turbo.json`](../../turbo.json), or
Turbo's strict environment mode strips it and there is nothing to replace. Adding one:
[Add a service](add-a-service.md#new-environment-variable).

## Local development

Copy the root [`.env.example`](../../.env.example) to an untracked `.env`. The local Compose file has its own Traefik and
needs none of the above.

## Verify

A deploy that fails with `missing <NAME>` from `render-env.sh` names the absent secret. After rotation, the run's health
step passes and `deployment/toolkit doctor` stays clean.
