# Monitoring

Observability is one stack shared by every project on the VPS (Prometheus, Alertmanager, Loki, Alloy, the Faro receiver, Grafana,
Umami). It lives in the Infrastructure repository (target `observability`, Compose project `observability`). This repository
no longer runs a stack of its own: it ships what it observes (rules, dashboards) as a bundle and joins the shared network.
The decision is [ADR 0007](../adr/0007-shared-observability-stack.md).

| Where                           | What                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| `grafana.jankominek.com`        | Grafana, behind Cloudflare Access. Our dashboards sit in the folder `Kreditozrouti`    |
| `umami.jankominek.com`          | Umami UI, behind Cloudflare Access. The team `kreditozrouti` holds our website         |
| `kreditozrouti.cz/stats/...`    | Same-origin tracker only: the script and `/api/send`, `/api/batch`; never the Umami UI |
| `kreditozrouti.cz/faro/collect` | Same-origin Faro collector for browser errors and web vitals                           |

Tracing is off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set; the shared stack has no OTLP receiver or Tempo.

## Collection contract

- A container that exposes metrics joins the external network `observability-network` and sets `prometheus.io/scrape=true` and
  `prometheus.io/port=<port>`. The API serves `/metrics` on port 80; each scraper replica on 9101. Web and MCP expose none.
  `/metrics` on the API rejects requests with proxy headers so it is not exposed through the public `/api` route.
- Every series and log stream carries `project` (`kreditozrouti`) and `env` (`production`), derived by the shared Alloy from the
  Compose project name. Loki has one tenant per project (`loki-kreditozrouti` datasource). Splitting this project out later is
  moving its tenant and bundle.
- Traefik routers for the app keep names matching `kreditozrouti-(api|web|mcp)-<suffix>` so the shared Alloy can select their
  access logs and metrics.
- The shared Alloy removes client IPs, query strings and private share or calendar path segments before storage, and drops
  container health and metrics request logs. The web app also strips sensitive URL parts before Faro and Umami send them.
- The Traefik routers for `/stats` and `/faro` are defined on the web service ([production Compose](../../deployment/production/docker-compose.production.yml))
  and point at the shared stack's Traefik services `umami` and `faro`. Only the tracker paths are routed.

## Logs and metrics

API and scraper log structured JSON. Keep fields such as `request_id`, `trace_id` and `job_name` in log events for correlation.
Useful LogQL queries (datasource `loki-kreditozrouti`):

```logql
{project="kreditozrouti", service="api", env="production", level="ERROR"}
{project="kreditozrouti", service="scraper", level="ERROR"}
{project="kreditozrouti", source="faro", kind="exception"}
```

Application metrics include HTTP request duration, BullMQ job counts and outcomes, worker success timestamps, scraper silent
failures and `app_build_info`. For the state of what we depend on:

| Metric                                                   | Meaning                                                                                                   |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `data_store_up{store}`                                   | 1 when MySQL answers a query and Redis accepts a write within 3 seconds, else 0                           |
| `redis_memory_used_bytes`, `redis_memory_max_bytes`      | At the limit Redis refuses writes                                                                         |
| `catalog_median_scrape_timestamp_seconds{semester,year}` | When half of the courses had been read; only for periods with a near or open registration, 0 = no courses |
| `catalog_listings_total{outcome}`                        | Complete catalog listings: `compared` with the stored courses, or `refused` because too many were missing |
| `studolog_responses_total{status}`                       | Answers of Studolog                                                                                       |
| `scraper_insis_responses_total{status}`                  | Answers of InSIS                                                                                          |
| `scraper_insis_pause_remaining_seconds`                  | Until InSIS may be asked again, 0 without a pause                                                         |
| `scraper_insis_pauses_total{reason}`                     | Pauses begun: `refused`, `unusable`, `limited`, `courses`                                                 |
| `scraper_insis_breaker_open`                             | 1 while the scraper leaves InSIS alone, see [pauses](../scraper/QUEUE.md#pauses)                          |

Both api replicas report the same state, so rules take the maximum, not the sum. The metrics page always answers: a value that
cannot be read in time is missing from it.

## The bundle

[`deployment/observability/`](../../deployment/observability/validate.sh) holds:

- `scrape.yml`: the edge metrics of our Traefik routers, relabelled to this project; the `edge_*` rules read nothing without it;
- `prometheus/rules/*.yml` and `prometheus/tests/*.test.yml` (promtool unit tests); every rule selects `project="kreditozrouti"`, every
  alert has a test that fires, one that stays silent, and a `runbook_url` to its section in [Alerts](../runbooks/alerts.md)
  (`contract.py` checks this);
- `loki/rules/*.yml` (log alerts);
- `grafana/dashboards/*.json` with datasource uids `prometheus`, `loki-kreditozrouti` and `umami`.

Alerts reach Discord through the shared Alertmanager, routed by `project`. The stack's own health (Prometheus, Loki, Alloy, Grafana,
Alertmanager down, delivery failures, the Watchdog heartbeat) and host-level alerts (disk, memory, swap) are Infrastructure's.
The overview dashboard still draws four host panels from the series labelled `project="infrastructure"`. The origin probes
(`OriginProbeFailing`) rely on the shared Alloy probing `kreditozrouti.cz`; if it does not, the rule stays silent.

Run `bash deployment/observability/validate.sh` (needs Docker) after changing the bundle. The reusable verification workflow runs it
when `deployment/observability/` changes.

## Deployment

The **Deploy Observability** workflow ([workflow](../../.github/workflows/deploy-observability.yml)) validates the bundle, copies it to the host and runs
`sudo /opt/observability/bin/install-bundle kreditozrouti <tarball>`. The installer places it in
`/srv/observability/projects/kreditozrouti/`, validates again and reloads Prometheus, Loki and Grafana; a refused bundle leaves the
previous one in place. It runs on every push to `main` that changes the bundle, and by hand.
Procedures: [Deploy and release](../runbooks/deploy-and-release.md#deploy-observability) and [Troubleshooting](../runbooks/troubleshooting.md#monitoring).
