# MySQL or Redis is down

Use this when `DataStoreDown` or `RedisMemoryHigh` fires, or when the site shows the symptoms below. Commands run on the VPS
as the deploy user. `svc` finds a container by its Compose label, also a stopped one:

```bash
svc() { docker ps -aq --filter label=com.docker.compose.project=kreditozrouti --filter "label=com.docker.compose.service=$1" | head -n 1; }
```

## Which one is it

The website itself and the timetables saved in browsers work in every case. A 200 from a health address proves only that a
process answers.

| Symptom                                                                      | Store                                                                |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| New searches and the generator fail after 5 seconds; share links open        | MySQL                                                                |
| Share and calendar links fail at once, and some searches after a few seconds | Redis                                                                |
| Searches work, but nothing can be shared and rate-limited actions answer 503 | Redis is [full](#redis-is-full) or [cannot save](#redis-cannot-save) |
| Everything is slow or fails, containers restart                              | Usually the host is out of memory or disk: `free -m`, `df -h`        |

```bash
docker inspect -f '{{.Name}} {{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$(svc mysql)" "$(svc redis)"
docker exec "$(svc api)" curl -s localhost/metrics | grep -E '^(data_store_up|redis_memory)'
docker logs --tail 50 "$(svc mysql)"
docker logs --tail 50 "$(svc redis)"
```

## It is stopped or missing

1. `df -h` first: starting a database on a full disk makes it worse. Free space with `docker image prune`; never prune
   volumes.
2. `docker start "$(svc mysql)"` (or `redis`). Missing altogether: **Rollback** with `operation=reconcile`, which creates it
   on its volume ([Reconcile](rollback-and-recovery.md#reconcile-bring-back-what-should-run)).
3. The api connects again by itself within half a minute. Do not restart it before: without its stores it does not start.

## It runs but does not answer

- **MySQL, too many or long queries:**
  `docker exec "$(svc mysql)" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -e "show full processlist"'`. End one with
  `kill <id>`.
- **MySQL, "Access denied":** the password in the api differs from the one in the database, usually in the middle of a
  [rotation](secrets-and-config.md#rotating-the-mysql-passwords).
- **Redis, "NOAUTH" or "WRONGPASS":** the same for the [Redis password](secrets-and-config.md#rotating-the-redis-password).
- **Anything else:** `docker restart -t 60 "$(svc mysql)"`. The time limit lets the database write everything out.

## Redis is full

Redis never deletes data to make room, because share and calendar links live in it. At its limit (256 MB) it refuses writes.

1. What fills it:

    ```bash
    docker exec "$(svc redis)" redis-cli info memory | grep -E 'used_memory_human|maxmemory_human'
    docker exec "$(svc redis)" redis-cli --memkeys -i 0.01 | tail -n 25
    ```

2. Cached answers (`cache:*`) are safe to delete; they expire within minutes anyway:

    ```bash
    docker exec "$(svc redis)" sh -c 'redis-cli --scan --pattern "cache:*" | xargs -r -n 200 redis-cli unlink' | tail -n 1
    ```

3. Queues (`bull:*`) shrink when their jobs are done; see [QueueBacklog](alerts.md#queuebacklog).
4. Real growth of `share:*` and `ical:*`: raise the limit now with
   `docker exec "$(svc redis)" redis-cli config set maxmemory 384mb` (the container may use 512 MB), then change it in the
   [production Compose file](../../deployment/production/docker-compose.production.yml). The command alone is lost with the
   next restart.

Never delete `share:*` or `ical:*`, and never run `flushall`.

If `redis-cli` answers `NOAUTH`, this container was started before the password moved into its environment. Run
`export REDISCLI_AUTH="$(docker exec "$(svc api)" printenv REDIS_PASSWORD)"` and add `-e REDISCLI_AUTH` after `docker exec`.

## Redis cannot save

Redis answers `MISCONF` and refuses writes when it cannot store its data. The disk is full or read-only: `df -h`, free
space, then `docker exec "$(svc redis)" redis-cli bgsave`. Writes return with the first successful save.

## The data is damaged or gone

Do not experiment on the only copy. Stop the container, keep the volume, and restore: [Backups](backups.md#restore). MySQL
holds the catalog, which a scrape can rebuild, and the partner keys, which it cannot. Redis holds the share and calendar
links.

## Verify

`data_store_up` is 1 for both stores, a new course search and a new share link work in the browser, and the alert is
resolved.
