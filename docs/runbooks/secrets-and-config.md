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

| Name                                                                                 | Kind     | What                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROJECT`                                                                            | variable | Route suffix of the Traefik routers (`prod`). Must not collide with another stack on the host                                                                                                                                                                           |
| `DOMAIN`                                                                             | variable | Public host (`kreditozrouti.cz`). Also used for the health checks                                                                                                                                                                                                       |
| `MYSQL_USER`, `MYSQL_DATABASE`, `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `MYSQL_URI` | secrets  | MySQL setup and the application connection string. `MYSQL_URI` must match the others                                                                                                                                                                                    |
| `REDIS_PASSWORD`, `REDIS_URI`                                                        | secrets  | Redis password (no single quote or backslash) and connection string                                                                                                                                                                                                     |
| `API_COMMAND_TOKEN`, `MCP_JWT_SECRET`                                                | secrets  | Application authentication. Rotating them invalidates tokens; after a new `MCP_JWT_SECRET` people must add the connector to their assistant again                                                                                                                       |
| `API_SESSION_SECRET`                                                                 | secret   | Not used any more. Keep it while a release from before 2026-12-26 may still be deployed: those do not start without it                                                                                                                                                  |
| `API_STUDOLOG_KEY`                                                                   | secret   | Optional Studolog partner key, server-side only. Empty hides the course ratings                                                                                                                                                                                         |
| `DISCORD_BUG_WEBHOOK_URL`                                                            | secret   | Optional Discord webhook of `#kreditozrouti-bugs`, server-side only. Receives the bug reports of the web app. Empty turns delivery off                                                                                                                                  |
| `UMAMI_WEBSITE_ID`                                                                   | secret   | Optional web analytics, written into the page of the web container. The website lives in the shared Umami at `umami.jankominek.com`                                                                                                                                     |
| `OPS_BASIC_AUTH`                                                                     | secret   | Required. htpasswd line(s) (`htpasswd -nbB user password`, comma separated for several users) for the Traefik basicAuth in front of `/ops/db` (Adminer) and `/ops/redis` (RedisInsight). Cloudflare Access on `kreditozrouti.cz/ops` is the first gate, this the second |

Generate secrets with `openssl rand -base64 32`. Dotenv values are written literally (single-quoted): `$`, `#` and
backticks are fine, but a single quote, a control character or a trailing backslash in a value fails the deploy without
printing it.

Settings that must survive a restore unchanged: `MYSQL_*` only matter for the new empty database being created, and a
restore loads the dump over it, so new values are fine as long as `MYSQL_URI` matches. On a running server the
passwords of MySQL and Redis change only with the steps [below](#rotating-the-redis-password), because a deploy never
recreates those two containers.

`API_TRUSTED_PROXY_HOPS` and `MCP_TRUSTED_PROXY_HOPS` are not secrets and stand in the production Compose file: both 2, for Cloudflare and Traefik. Check it after any
change to the proxies: open `https://kreditozrouti.cz/api/nope` from home, then read the newest error in `GET /api/admin/stats`. Its `ip`
must be the network of your own address (`curl https://ifconfig.me`), not one of Cloudflare's.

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
current values of `MYSQL_ROOT_PASSWORD`, `API_COMMAND_TOKEN`, `MCP_JWT_SECRET`, and the
`OPS_BASIC_AUTH` source password.

## Rotating a secret

1. Change it in GitHub (environment level wins over repository level). `gh secret set <NAME> --env production` asks for the
   value, so it stays out of the shell history. Backup and alert values: edit the Toolkit's `scripts/.setup-secrets.env`,
   rerun `setup-secrets.py --apply`, then **Host Sync**.
2. Dispatch **Deploy** for that environment. Rollback restores the _saved_ values: it never picks up a rotation, and rolling
   back to a release from before it brings the old value back.
3. SSH keys: add the new public key to the deploy user first, switch `SSH_PRIVATE_KEY`, then remove the old key.
4. MySQL and Redis passwords: the two sections below. A deploy alone would lock the applications out.

The value leaked? Start with the [incident page](security-incident.md), which has the steps for each secret.

## Rotating the Redis password

Both passwords are valid until step 5, so the order matters and nothing is urgent between the steps. Expect a few seconds of
errors in step 5; choose a quiet hour, not a registration day. Rehearsed on a local copy: share links survive, and the old
password is refused afterwards.

1. Local: make a value with `openssl rand -hex 32` and store it in the password manager.
2. VPS as deploy: let Redis accept it next to the old one. `read` asks for the new value:

    ```bash
    svc() { docker ps -q --filter label=com.docker.compose.project=kreditozrouti --filter "label=com.docker.compose.service=$1" | head -n 1; }
    export REDISCLI_AUTH="$(docker exec "$(svc api)" printenv REDIS_PASSWORD)"
    read -rs NEW
    printf 'ACL SETUSER default >%s\n' "$NEW" | docker exec -i -e REDISCLI_AUTH "$(svc redis)" redis-cli   # OK
    ```

    This is lost when Redis restarts. If it does before step 5, repeat this step.

3. Local: `gh secret set REDIS_PASSWORD --env production`, and `REDIS_URI` too if it contains the password.
4. GitHub: **Deploy** with `mode=build`. New images make the toolkit replace the replicas one after the other. The run must be
   green.
5. VPS as deploy: remove the container, never the volume `kreditozrouti-redis-volume-prod`:

    ```bash
    docker stop -t 60 "$(svc redis)" && docker rm "$(docker ps -aq --filter label=com.docker.compose.project=kreditozrouti --filter label=com.docker.compose.service=redis)"
    ```

    At once, as root: `sudo systemctl restart toolkit-kreditozrouti-reconcile.service` (`start` does nothing once it has run at boot). It creates Redis with the new password on the same data. **Rollback** with `operation=reconcile` does the same, but Redis stays away until GitHub has found a runner.

6. Check that the old password is refused and the new one works:

    ```bash
    docker exec -e REDISCLI_AUTH "$(svc redis)" redis-cli ping   # WRONGPASS: the shell still holds the old one
    docker exec "$(svc redis)" redis-cli ping                    # PONG
    unset REDISCLI_AUTH NEW
    ```

    Open an old share link and create a new one.

## Rotating the MySQL passwords

The same idea: MySQL keeps the old password valid until it is discarded. Also rehearsed on a local copy.

1. Local: make two values with `openssl rand -hex 32`, one for the application, one for root.
2. VPS as deploy: see which accounts exist, then give each a second password. `<user>` is the value of `MYSQL_USER`:

    ```bash
    svc() { docker ps -q --filter label=com.docker.compose.project=kreditozrouti --filter "label=com.docker.compose.service=$1" | head -n 1; }
    sql() { docker exec -i "$(svc mysql)" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --user=root'; }
    echo "SELECT user, host FROM mysql.user WHERE user NOT LIKE 'mysql.%';" | sql
    read -rs APP
    read -rs ROOT
    sql <<SQL
    ALTER USER '<user>'@'%' IDENTIFIED BY '$APP' RETAIN CURRENT PASSWORD;
    ALTER USER 'root'@'%' IDENTIFIED BY '$ROOT' RETAIN CURRENT PASSWORD;
    ALTER USER 'root'@'localhost' IDENTIFIED BY '$ROOT' RETAIN CURRENT PASSWORD;
    SQL
    ```

3. Local: `gh secret set <NAME> --env production` for `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD` and `MYSQL_URI` (it contains the
   application password).
4. GitHub: **Deploy** with `mode=build`; the run must be green.
5. VPS as deploy: `docker stop -t 60` and `docker rm` the `mysql` container as in step 5 above, never the volume
   `kreditozrouti-mysql-lts-volume-prod`; then **Rollback** with `operation=reconcile`. The backup reads the root password from the
   container, so it needs the new one there. Searches fail for about 15 seconds.
6. VPS as deploy: end the old passwords, then `unset APP ROOT`:

    ```bash
    sql <<'SQL'
    ALTER USER '<user>'@'%' DISCARD OLD PASSWORD;
    ALTER USER 'root'@'%' DISCARD OLD PASSWORD;
    ALTER USER 'root'@'localhost' DISCARD OLD PASSWORD;
    SQL
    ```

7. A course search works, and `bash deployment/toolkit backup run` succeeds (from a
   [checkout on the server](rollback-and-recovery.md#a-checkout-on-the-server)).

## Web runtime settings

One web image serves every environment. The build puts placeholders for `VITE_FARO_COLLECTOR_URL`, `VITE_APP_VERSION`,
`VITE_APP_ENV` and `VITE_UMAMI_WEBSITE_ID` into `index.html`, and
[`docker-entrypoint.sh`](../../apps/web/docker-entrypoint.sh) replaces them from the container environment at start. They stand
only in the page, which is never cached: the files in `/assets` are cached for a year under names made from their content, so
they must be the same in every container. The image always asks the API under `/api` of its own address. Every such variable must also be in `build.env` of the root [`turbo.json`](../../turbo.json), or
Turbo's strict environment mode strips it and there is nothing to replace. Adding one:
[Add a service](add-a-service.md#new-environment-variable).

## Local development

Copy the root [`.env.example`](../../.env.example) to an untracked `.env`. The local Compose file has its own Traefik and
needs none of the above.

## Verify

A deploy that fails with `missing <NAME>` from `render-env.sh` names the absent secret. After rotation, the run's health
step passes and `deployment/toolkit doctor` stays clean.
