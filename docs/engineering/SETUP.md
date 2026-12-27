# Local development

## Prerequisites

- Node.js 24 (the version used in CI), Corepack, and pnpm (version pinned in the root `package.json`)
- Docker with Compose for MySQL and Redis
- Make and Bash for the root convenience commands

## Start

```bash
cp .env.example .env
make install
make dev
```

Set local values in `.env` before starting the services. The template lists all available variables. `make dev` starts only MySQL and Redis in Docker, then runs the API, web app, scraper, MCP server, and shared-package watchers on the host through Turbo. The API runs database migrations and seeds on startup.

For a full containerized stack behind local Traefik, use `make up` instead of `make dev`. It builds and starts the API, web, scraper, MCP, MySQL, Redis, and Traefik. Adminer is stopped by default; `docker compose -f docker-compose.local.yml --profile admin up -d adminer` starts it.

| Service           | Host-based `make dev`                 | Full Compose `make up`                |
| ----------------- | ------------------------------------- | ------------------------------------- |
| Web               | http://localhost:45173                | http://localhost/                     |
| API               | http://localhost:40080                | http://localhost/api                  |
| MCP               | http://localhost:3000/mcp             | http://localhost/mcp                  |
| Traefik dashboard | -                                     | http://localhost:8080/dashboard/      |
| Adminer           | http://localhost:48080 once started   | http://localhost:48080 once started   |
| MySQL             | `localhost:43306` (`MYSQL_HOST_PORT`) | `localhost:43306` (`MYSQL_HOST_PORT`) |
| Redis             | `localhost:46379` (`REDIS_HOST_PORT`) | `localhost:46379` (`REDIS_HOST_PORT`) |

If another local project already uses 43306 or 46379, set `MYSQL_HOST_PORT` / `REDIS_HOST_PORT` in `.env` and point `MYSQL_URI` / `REDIS_URI` at the new ports. The URIs take no query parameters; mysql2 warns on unknown ones such as `sslmode` or `schema`.

To run one service, use `pnpm --filter=@kreditozrouti/api run dev`, replacing `api` with `web`, `scraper`, or `mcp` as needed. `make down` stops the local containers.

## A second stack for tests and for trying a branch

`docker-compose.isolated.yml` starts another MySQL (`127.0.0.1:47306`) and Redis (`127.0.0.1:47379`) with their own project name and volumes, so they run beside `make dev`. There is no scraper, and the keys for Studolog and Discord are always empty: nothing in this stack can ask an outside service for anything. Pressing the refresh button of a course only puts a job into a queue that nobody reads.

```bash
docker compose -f docker-compose.isolated.yml up -d --wait
pnpm exec turbo run build
```

Build the web app with `VITE_API_URL=/api`. In Git Bash on Windows, use PowerShell for that (`$env:VITE_API_URL='/api'`), because Git Bash turns `/api` into a path.

| Command                                                                              | What it does                                                                                                     |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `node e2e/api.mjs --port 47080 --web 47173`                                          | Runs the built API against this database                                                                         |
| `node e2e/server.mjs --dist apps/web/dist --port 47173 --api http://127.0.0.1:47080` | Serves the built web app with the API under `/api`; `--ratings` adds invented Studolog ratings                   |
| `pnpm --filter @kreditozrouti/e2e run e2e`                                           | Browser tests: fresh database `kreditozrouti_e2e` with the courses from `e2e/seed/courses.json`, its own servers |

The browser tests need a build with `VITE_API_URL=/api` (in Git Bash also `MSYS2_ENV_CONV_EXCL=VITE_API_URL`, or it becomes a Windows path) and `pnpm --filter @kreditozrouti/e2e exec playwright install` once. The suite runs under the security headers of the site and fails when a page breaks the content policy or asks a host other than Google Fonts; open a second browser with the `anotherVisitor` fixture, which has the same guard and date. Add `--project=chromium` for one browser, which is what `test-browser.yml` runs on pull requests. Lecturer names and long texts in the prepared courses are invented; `e2e/seed/export.mjs` makes the file again from a filled database.

## Common commands

| Command                       | Purpose                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------ |
| `make format`                 | Format workspaces                                                                                |
| `make build`                  | Build workspaces                                                                                 |
| `pnpm verify` / `make verify` | Run lint, conventions, boundaries, tests, type-check, and builds                                 |
| `pnpm test:db`                | Run the tests on a throwaway MySQL and Redis in Docker ([details](../api/DATABASE.md))           |
| `pnpm rehearse:restore`       | Rehearse a backup and restore on throwaway servers ([details](../runbooks/backups.md#rehearsal)) |
| `pnpm conventions`            | Check typography, record ids and Markdown links ([conventions](CONVENTIONS.md))                  |
| `make clear`                  | Flush the local Redis database, including queues and shares                                      |

Vite reads `VITE_*` values when it starts or builds, so restart it after changing local values. A new one must also be declared in `turbo.json`; those that a production container sets are listed under [web runtime settings](../runbooks/secrets-and-config.md#web-runtime-settings).

For API commands and database details, see the [API guide](../api/README.md). For production configuration, see the [runbooks](../runbooks/README.md).
