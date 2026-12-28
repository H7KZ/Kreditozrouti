# Alerts

Use this when an alert of this project arrives in Discord. Each alert has a heading with its name: what it means, what to
look at first, what to do. The rules are in
[`prometheus/rules/alerts.yml`](../../deployment/observability/prometheus/rules/alerts.yml) and
[`loki/rules/alerts.yml`](../../deployment/observability/loki/rules/alerts.yml); each one links here.

Commands run on the VPS as the deploy user. Define the helper once per session; it finds a container by its Compose label:

```bash
svc() { docker ps -q --filter label=com.docker.compose.project=kreditozrouti --filter "label=com.docker.compose.service=$1" | head -n 1; }
```

## ServiceDown

No replica of the api or the scraper answered Prometheus for 5 minutes. While it fires, the alerts it explains are muted.

1. `docker ps -a --filter label=com.docker.compose.project=kreditozrouti` and `docker logs --tail 100 <container>`.
2. The api does not start without MySQL and Redis: look at [MySQL or Redis is down](data-stores-down.md) first.
3. Containers missing: [reconcile](rollback-and-recovery.md#reconcile-bring-back-what-should-run). Broken since a release:
   [roll back](rollback-and-recovery.md#roll-back-a-release-github).
4. The site works but the alert stays: Prometheus cannot reach `/metrics`; see [Monitoring](troubleshooting.md#monitoring).

## ReplicaDown

One of two replicas of the api or the scraper is away for 5 minutes. Visitors notice nothing yet, but nothing is left to
take over.

1. `docker ps -a --filter label=com.docker.compose.service=api` (or `scraper`): is one restarting, unhealthy or missing?
2. Read its log. `docker inspect -f '{{.State.OOMKilled}} {{.State.ExitCode}}' <container>` shows a memory kill.
3. [Reconcile](rollback-and-recovery.md#reconcile-bring-back-what-should-run) starts what is missing.

## OriginProbeFailing

The public address did not give the expected answer for 3 minutes. The shared stack asks like a visitor, through DNS and
Cloudflare, so the fault can lie there as well.

1. The same question by hand, past Cloudflare, on the VPS: `curl -sS --resolve kreditozrouti.cz:443:127.0.0.1 https://kreditozrouti.cz/api/health` (`/` for web, `/mcp/health` for mcp).
2. The api and mcp must answer JSON with `"status":"ok"`. A 503 with `"type":"UNAVAILABLE"` and `Retry-After: 10` comes from the web container:
   Traefik has no container left for that route, so check its health and its labels
   ([Routes and TLS](troubleshooting.md#routes-and-tls)). MySQL or Redis alone does not cause this; that is
   [DataStoreDown](#datastoredown).
3. All three fail: Traefik or the certificate, which belong to the Infrastructure repository. It works past Cloudflare
   and not without `--resolve`: Cloudflare or DNS.

## EdgeErrorBudgetBurnFast

Traefik answered more than 14.4 % of the requests of one service with a server error over the last hour, and still does.

1. `docker logs --since 15m "$(svc api)" | grep '"level":"ERROR"' | tail -n 20` (or the service in the alert).
2. Started with a release: [roll back](rollback-and-recovery.md#roll-back-a-release-github) first, look for the cause later.
3. Otherwise check [MySQL and Redis](data-stores-down.md).

## EdgeErrorBudgetBurnSlow

More than 6 % server errors over 6 hours. The same steps as [the fast one](#edgeerrorbudgetburnfast), without the hurry.

## ApiSlowRequests

More than 5 % of the api requests take longer than the target for 10 minutes.

1. `docker stats --no-stream`: is the api or MySQL at its CPU or memory limit?
2. `docker exec "$(svc mysql)" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -e "show full processlist"'` shows long queries.
3. On a registration day the load is real. Do not start a scrape or a deploy then.

## WorkerJobsFailing

More than 3 jobs of one queue failed in 15 minutes. A job counts once, after its last attempt. `ScraperRequestQueue`: pages could not be fetched or read, see
[InSIS refuses us](insis-refuses-us.md). `ScraperResponseQueue`: results could not be stored, see
[ScrapeResultsFailed](#scraperesultsfailed).

## ScrapeResultsFailed

Scraped pages could not be stored even after all retries, so the data in MySQL stays old. Failed results are kept for a
day and can be stored again without asking InSIS.

1. See why:

    ```bash
    docker exec -i "$(svc api)" node - <<'JS'
    const { Queue } = require('bullmq')
    const queue = new Queue('ScraperResponseQueue', { connection: { host: 'redis', password: process.env.REDIS_PASSWORD } })
    queue.getFailed(0, 9)
        .then(jobs => jobs.forEach(job => console.log(job.id, job.name, job.failedReason)))
        .finally(() => queue.close())
    JS
    ```

2. Fix the cause: usually MySQL was away ([MySQL or Redis is down](data-stores-down.md)), or a new release cannot store the
   result.
3. Store them again: the same command with `queue.retryJobs({ state: 'failed' })` in place of `getFailed` and `then`.
4. The alert ends when none is left, at the latest a day after the last failure.

## QueueBacklog

`ScraperResponseQueue`: more than 50 results wait for 15 minutes, so the api stores slower than the scraper delivers; check
its log and MySQL. `ScraperRequestQueue`: more than 50 pages wait for 3 hours. During a full scrape that is normal for some
hours; otherwise see whether the scraper is paused ([InSIS refuses us](insis-refuses-us.md)). Never raise the request rate
to catch up.

To take a page out of the queue, remove its job through BullMQ, with the number at the end of its InSIS address in place of
`<id>`:

```bash
docker exec -i "$(svc api)" node - <id> <<'JS'
const { Queue } = require('bullmq')
const queue = new Queue('ScraperRequestQueue', { connection: { host: 'redis', password: process.env.REDIS_PASSWORD } })
queue.getJobs(['prioritized', 'waiting', 'delayed', 'failed'])
    .then(jobs => jobs.filter(job => job.data.url?.endsWith(`=${process.argv[2]}`)))
    .then(jobs => Promise.all(jobs.map(async job => console.log(job.id, job.name, await queue.remove(job.id)))))
    .finally(() => queue.close())
JS
```

This also frees the key `de:InSIS:Course:<id>`, which keeps a page from being queued twice. Do not delete a job's hash in
RedisInsight: its number stays in the queue and its key in Redis until the page is queued again.

## ScheduledJobStale

A scheduled job has not succeeded in the time it should have; the alert names it. The jobs and their times:
[production schedules](../api/JOBS.md#production-schedules).

1. `docker logs --since 26h "$(svc api)" | grep '"level":"ERROR"' | tail -n 20`, the same for `scraper` (academic schedules
   and faculty timetables run there).
2. Is the scheduler still registered? The operator statistics list it under `schedulers`:

    ```bash
    docker exec "$(svc api)" sh -c 'printf "Authorization: Bearer %s" "$API_COMMAND_TOKEN" | curl -s -H @- localhost/admin/stats'
    ```

3. `docker restart "$(svc api)"` registers the schedulers again. A missed daily check can wait for the next night, unless a
   registration is open; then start it with its [operator command](../api/ENDPOINTS.md#operator-routes).

## CatalogDataStale

A course registration is near or open, and half of its courses were last read from InSIS more than 30 hours ago. Students
may plan with old times.

1. Is the scraper paused? See [InSIS refuses us](insis-refuses-us.md).
2. Did the nightly check run? See [ScheduledJobStale](#scheduledjobstale).
3. Are results failing? See [ScrapeResultsFailed](#scraperesultsfailed).
4. Cause removed: the next night catches up. Only when a registration is running now, start one full catalog scrape with
   `POST /commands/insis/catalog` ([operator routes](../api/ENDPOINTS.md#operator-routes)); never two at the same time.

## CatalogDataMissing

A registration window is open for a day and we have no course of that semester. Either InSIS has not published the catalog
yet (look at it in a browser; then wait), or the scrape does not find it: the same steps as
[CatalogDataStale](#catalogdatastale).

## CatalogListingRefused

The nightly catalog listing missed more than 10 % of the courses we store for a semester, on two nights. It is not compared
then, so courses that InSIS has cancelled stay in the search. Nothing is deleted.

1. The numbers are in the log: `docker logs --since 50h "$(svc api)" | grep '"refused"' | tail -n 5` shows `stored`, `listed`
   and `unlisted` for each semester.
2. Do the pages of the scraper fail? See [ScraperSilentFailures](#scrapersilentfailures).
3. The listing is right and that many courses are really gone: raise `MAX_UNLISTED_SHARE` in
   `apps/api/src/Jobs/ScraperResponseInSISCatalogJob.ts`. Each missing course is then asked for every night, and deleted when
   its own page is reported missing twice, at least 20 hours apart.

## InSISRefusesUs

InSIS refused the scraper, asked it to slow down, or sent pages that are not what we asked for. The scraper paused by
itself. Continue with [InSIS refuses us](insis-refuses-us.md).

## StudologKeyRefused

Studolog answered 401 or 403 to our key. Course ratings are no longer refreshed and disappear when they are 7 days old.

1. `docker logs --since 2h "$(svc api)" | grep studolog | tail -n 5`. After a refusal the api asks only once an hour.
2. Has the key been replaced or revoked? Ask the Studolog team; do not try the key from other machines.
3. Set the new key as `API_STUDOLOG_KEY` and deploy ([Rotating a secret](secrets-and-config.md#rotating-a-secret)). An empty
   value hides the ratings cleanly.

## DataStoreDown

Neither api replica gets an answer from MySQL, or Redis does not accept writes, for 2 minutes. The alert names the store.
Continue with [MySQL or Redis is down](data-stores-down.md).

## RedisMemoryHigh

Redis uses more than 80 % of its memory limit. From 85 % on nobody can make a new share or calendar link. At 100 % it
refuses writes: no scrapes, and rate-limited routes answer 503. Continue with [Redis is full](data-stores-down.md#redis-is-full).

## PartnerQuotaStoreUnavailable

The partner API cannot count requests in Redis for 5 minutes. Partners are served without a quota meanwhile, on purpose
([ADR 0003](../adr/0003-partner-api-rate-limit-fails-open.md)). Fix Redis: [MySQL or Redis is down](data-stores-down.md).

## ScraperSilentFailures

More than 50 pages in 6 hours were read without an error but without the expected content. The page layout of InSIS has
probably changed, or a login page came back.

1. `docker logs --since 6h "$(svc scraper)" | grep '"level":"WARN"' | tail -n 20` names the pages.
2. Open one of them in a browser and compare it with the fixtures of the scraper tests. Fix the extraction with a new
   fixture.
3. Stored data is safe: a result that lacks a section does not erase the stored one.

## ContainerOOMKilled

A container used more memory than its limit and was killed; Docker has started it again. `docker stats --no-stream` shows
the use. Once after a big scrape is worth a note, repeated is a leak or a limit that is too low
([production Compose](../../deployment/production/docker-compose.production.yml)).

## LogErrorBurst

More than 20 error lines of one service in 10 minutes. Read them in Grafana (Explore, `loki-kreditozrouti`):
`{project="kreditozrouti", service="<service>", level=~"ERROR|FATAL"}`. Usually another alert here names the cause.

## FrontendErrorSpike

More than 20 errors in visitors' browsers in 10 minutes: `{project="kreditozrouti", source="faro", kind="exception"}`. If it
started with a release, open the page yourself and [roll back](rollback-and-recovery.md#roll-back-a-release-github) when it
is broken. One browser with an extension can cause it alone; then every line has the same session.

## Verify

The alert is reported as resolved in Discord. If it returns within a day, the cause is still there.
