# InSIS refuses us

Use this when `InSISRefusesUs` fires, the scraper log says `scraper.insis_paused`, or the school contacts us about our
requests. We are guests at InSIS: our data may get old, their system must not get slow because of us.

The scraper has already stopped by itself. It waits a minute, then lets one single request test whether InSIS answers, and
waits longer after each refusal, up to 6 hours. When only the course pages are closed, only the scrape of courses stops. When InSIS says how long to
wait, that time counts, unless it asks again after it: then our own longer waits count too.

**Do not** delete the pause in Redis, restart the scraper to try again, raise the request rate, or send the requests from
another address. Each of these can turn a pause into a block.

## Find the reason

On the VPS as the deploy user:

```bash
svc() { docker ps -q --filter label=com.docker.compose.project=kreditozrouti --filter "label=com.docker.compose.service=$1" | head -n 1; }
docker logs --since 24h "$(svc scraper)" | grep -E 'insis_paused|insis_(courses_)?resumed' | tail -n 10
docker exec "$(svc scraper)" wget -qO- http://127.0.0.1:9101/metrics | grep '^scraper_insis_'
```

There are two scraper replicas; the one that began the pause has the line in its log.

| `reason`   | Means                                                                                                   | Do                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `limited`  | InSIS asked for a break (429 or `Retry-After`)                                                          | Wait. If it returns every night, [lower the rate](#lower-the-rate)                                                                                         |
| `refused`  | InSIS forbids our requests (403)                                                                        | Open InSIS in a browser from your own connection. If it works there, [they blocked us](#insis-blocked-us)                                                  |
| `unusable` | Several pages in a row and the catalog were a login, a maintenance or an error page                     | Look at InSIS in a browser. Maintenance: wait. A new page layout: fix the extraction with a new fixture                                                    |
| `courses`  | 50 courses of a scrape in a row were unusable while the catalog works; only the scrape of courses waits | Open the syllabus of a course in a browser. A login page or 403: as for `refused`. It works: InSIS changed the page, fix the extraction with a new fixture |

If `scraper_insis_pause_remaining_seconds` is 0 while `scraper_insis_breaker_open` is 1, the pause is over and nothing has asked
InSIS since. The next scrape tests it; to know now, refresh one course on the website.

## Lower the rate

Change the default of `INSIS_RATE_LIMIT_RPS` (and `INSIS_RATE_LIMIT_BURST`) in the
[production Compose file](../../deployment/production/docker-compose.production.yml) and deploy. It is the limit of all
replicas together. Raise it again only with the school's agreement
([ADR 0002](../adr/0002-global-insis-rate-limit-not-a-concurrency-knob.md)).

## InSIS blocked us

1. **Stop asking.** Stop both scraper replicas, so that not even the test requests go out:

    ```bash
    docker stop -t 60 $(docker ps -q --filter label=com.docker.compose.project=kreditozrouti --filter label=com.docker.compose.service=scraper)
    ```

    `ServiceDown` for the scraper then fires; that is expected. A deploy, a reconcile or a reboot starts them again, so do
    not deploy meanwhile, and stop them again after a reboot.

2. **Write to the InSIS administrators.** Say who we are, what we read (public catalog pages only), how fast and since when,
   that we have stopped, and ask what they are comfortable with.
3. **Tell visitors** when a registration is near: times may be old, and InSIS is what counts.
4. **Start again only with their agreement**, at the rate they name: lower the rate, deploy, and watch the metrics above for
   an hour.

## Verify

`scraper_insis_breaker_open` is 0, the log says `scraper.insis_resumed` (`scraper.insis_courses_resumed` for reason `courses`), and the next nightly scrape finishes
([CatalogDataStale](alerts.md#catalogdatastale) stays silent).
