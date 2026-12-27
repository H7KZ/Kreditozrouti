# Add a service or environment

Use this to add a container service to the application, to add a setting, or to add a whole environment. The deployed
model is: one Compose file set per environment under `deployment/<environment>/`, prebuilt images pinned by digest, and
Traefik discovering services by Docker labels on the external `public-network`. Nothing is built on the VPS.

## What exists

| Service | Runtime        | Internal port | Health                           | Image source              |
| ------- | -------------- | ------------- | -------------------------------- | ------------------------- |
| API     | Node, non-root | 80            | `GET /serving`                   | `apps/api/Dockerfile`     |
| Web     | nginx          | 80            | BusyBox `wget` on `127.0.0.1:80` | `apps/web/Dockerfile`     |
| Scraper | Node worker    | 9101 metrics  | Container and scrape checks      | `apps/scraper/Dockerfile` |
| MCP     | Node, non-root | 3000          | `GET /health`                    | `apps/mcp/Dockerfile`     |

Dockerfiles are multi-stage: prune the Turbo workspace, install with the frozen pnpm lockfile, build, copy the output into
a runner image. The API runs database migrations at startup. The scraper serves `/metrics` only inside the observability
network and has no public route.

Networks and volumes (all external to Compose, declared in `deployment/production/networks.yml` / `volumes.yml`):

| Resource                                                                 | Used by                                              | Created by                                                      |
| ------------------------------------------------------------------------ | ---------------------------------------------------- | --------------------------------------------------------------- |
| `public-network`                                                         | Traefik, web, API, MCP                               | Infrastructure's Traefik                                        |
| `kreditozrouti-ops-network`                                              | Traefik, Adminer, RedisInsight                       | Infrastructure                                                  |
| `kreditozrouti-mysql-network-prod`                                       | MySQL, API, MCP, Adminer                             | Toolkit, on first deploy                                        |
| `kreditozrouti-redis-network-prod`                                       | Redis, API, scraper, RedisInsight                    | Toolkit, on first deploy                                        |
| `observability-network`                                                  | API, scraper, and the shared Prometheus, Loki, Alloy | The shared observability stack                                  |
| `kreditozrouti-mysql-lts-volume-prod`, `kreditozrouti-redis-volume-prod` | Persistent data                                      | Toolkit, on first deploy (MySQL: [LTS move](mysql-lts-move.md)) |

Toolkit creates missing `kreditozrouti-*` networks and volumes itself, so none are created by hand. `public-network` and
`observability-network` are owned by the Infrastructure repository. Redis uses
append-only persistence and `noeviction`; retain its volume when redeploying.

## Add a service

1. **Image.** Add `apps/<name>/Dockerfile` (build context is the repository root) and list the service name where images are
   enumerated: `deployment/resolve-release.py` (`SERVICES`), `deployment/package-release.py` (`app_services`),
   `registry-cleanup.yml` (default packages), and the description in `_build.yml`.
2. **Workflow.** In `deploy.yml` add a `build-<name>` job, its `<name>_digest` output on `resolve` and the matching
   `needs`/`if` conditions of `deploy`; in `_deploy.yml` add the
   `<name>_digest` input and pass it as `<NAME>_DIGEST` to the packet step. A release must always carry every service's
   digest together.
3. **Compose.** Add the service to `deployment/production/docker-compose.production.yml` with
   `image: ${IMAGE_REGISTRY}/${IMAGE_PREFIX}/<name>${<NAME>_IMAGE_REFERENCE:-:${<NAME>_IMAGE_TAG:-latest}}`
   (toolkit pins the digest; the variables are set by `package-release.py`), a healthcheck, bounded logging, resource
   limits and the restrictions of the other application containers (`<<: *least-privilege`). Pin third-party images to an exact version tag, never `latest`.
4. **Routing.** Join `public-network` and set the Traefik labels (the same contract in every ingress mode):

    ```yaml
    labels:
        - 'traefik.enable=true'
        - 'traefik.http.routers.kreditozrouti-<name>-${PROJECT}.rule=Host(`${DOMAIN}`) && PathPrefix(`/<name>`)'
        - 'traefik.http.routers.kreditozrouti-<name>-${PROJECT}.entrypoints=websecure'
        - 'traefik.http.routers.kreditozrouti-<name>-${PROJECT}.tls=true'
        - 'traefik.http.routers.kreditozrouti-<name>-${PROJECT}.tls.certresolver=letsencrypt'
        - 'traefik.http.services.kreditozrouti-<name>-${PROJECT}.loadbalancer.server.port=<port>'
    ```

    Router names must match `kreditozrouti-(api|web|mcp)-<suffix>` for the shared Alloy to select the service's metrics and access
    logs; changing the pattern needs a matching change in Infrastructure's Alloy configuration. Add the route to the
    health URLs in `package-release.py` if it is user-facing, and to [DNS and HTTPS](../setup/DNS.md).

5. **Data.** Give a stateful service its own `kreditozrouti-<engine>-network-prod` network and
   `kreditozrouti-<engine>-volume-prod` volume in `networks.yml`/`volumes.yml`, and add a component
   to `deployment/backup/components.sh` ([Backups](backups.md)). A major-version change of a data image needs a reviewed
   migration ([Rollback and recovery](rollback-and-recovery.md#database-image-or-volume-problems)).
6. **Monitoring.** To expose metrics join `observability-network` and set `prometheus.io/scrape=true` and
   `prometheus.io/port=<port>` labels; rules and dashboards go in `deployment/observability`. See [Monitoring](../architecture/MONITORING.md).
7. **Verify.** `docker compose config` on every changed Compose file with dummy variables, `bash deployment/toolkit verify`,
   then run it locally (`make up`), **Deploy** and check the route.

## New environment variable

A value the application reads: add the GitHub secret or variable ([Secrets and config](secrets-and-config.md)), map it in
the `Build private incoming packet` step of `_deploy.yml`, write it in `deployment/render-env.sh` (`require` it if
mandatory) and reference it from the Compose `environment:`. A web `VITE_*` value is a placeholder in the page and replaced
at container start: also add it to `apps/web/Dockerfile`, `apps/web/docker-entrypoint.sh`, `PAGE_SETTINGS` in
`apps/web/vite.config.ts` and `build.env` in the root `turbo.json`, and read it with `readSetting()`.

## New environment

Copy `deployment/production/` to `deployment/<environment>/` (files `networks.yml`, `volumes.yml`,
`docker-compose.<environment>.yml`), give it its own `PROJECT`, network and volume suffixes and Compose project name, then
register it: `RELEASE_TARGETS` in `deployment/toolkit.conf`; the allowed environments in `deployment/resolve-release.py`,
`deployment/package-release.py` (plus its Compose project name) and `deployment/render-env.sh`; the `Validate` and SSH
regular expressions (today `^production$`) in `_deploy.yml` and `rollback.yml`; the `environment` choice of `rollback.yml`; and an `environment`
input in `deploy.yml`, which today deploys only `production`. Create the GitHub Environment and run
`sudo deployment/toolkit install --deploy-user deploy` on the VPS to refresh the control copy.

## Database and Redis UIs

Adminer is `https://<domain>/ops/db` and RedisInsight `https://<domain>/ops/redis`, both in the production Compose project.
Each route passes two gates: Cloudflare Access on `<domain>/ops`, then a Traefik basicAuth built from the `OPS_BASIC_AUTH`
secret ([Secrets and config](secrets-and-config.md)). Adminer then asks for the MySQL user and password. RedisInsight has no
login of its own: whoever passes the two gates reaches this project's Redis, which is preconfigured (`RI_REDIS_*`). After each
restart accept its terms once (untick analytics) and the connection appears.
Adminer offers exactly one server, this project's `mysql` (the `login-servers` plugin in the Compose `configs`), and both
containers sit only on `kreditozrouti-ops-network` (Traefik and these two UIs) plus their own data network, never `public-network`, so they cannot reach anything else. Never publish the
MySQL root credentials. Never add an `/ops` router without the basicAuth middleware.

## Local Compose

The root [`docker-compose.local.yml`](../../docker-compose.local.yml) is developer-only and has its own pinned Traefik.
`make dev` starts only MySQL and Redis and runs the watchers on the host; `make up` builds and starts the four services
behind local Traefik (`/` web, `/api` API, `/mcp` MCP; dashboard at `http://localhost:8080/dashboard/`); the Compose profile
`admin` adds Adminer on `127.0.0.1:48080`. It has no observability services and nothing here changes it.

## Verify

`bash deployment/toolkit verify` passes, `docker compose config` accepts every Compose file, the service runs under
`make up`, a **Deploy** finishes green and the new route answers.
