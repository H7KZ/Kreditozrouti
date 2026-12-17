# MySQL LTS move

Use this once to move production MySQL from `26.7.0` (Innovation line, supported only until the next Innovation release) to
**9.7 LTS** (`9.7.4.1`; premier support to 2031-04-30). It touches production data, so the host steps are owner steps.
There is no deployed development environment; local Compose gets the new image on the next `make up`.

## Why dump and load, and why a new volume

MySQL supports no in-place downgrade from an Innovation release to an earlier series, so a 9.7 server can never open the 26.x
data directory. The data moves as a logical dump into a **new, empty** volume, `kreditozrouti-mysql-lts-volume-prod`. The old
volume `kreditozrouti-mysql-volume-prod` is never written and never removed by any step here: it is the rollback.
The same procedure and pin as the Ohlidame move (`mysql:9.7.4.1`, digest `sha256:2649e23c...`).

Proven on throwaway containers (2026-12-17): all 24 API migrations apply to an empty 9.7.4 server and a second run applies nothing;
the production server flags (`--innodb_sort_buffer_size`, `--max_sort_length`, `--temptable_max_ram` and the rest) are accepted;
`mysql-lts-move.sh` moved a seeded 8.4 database (table, view, trigger, blob and multibyte data) with identical row counts and
`CHECKSUM TABLE EXTENDED` per table.

## The script

[`deployment/production/mysql-lts-move.sh`](../../deployment/production/mysql-lts-move.sh), run as the deploy user from a checkout of this
branch (it needs only `docker` and reads the root password from the running container; the dump is plaintext production data,
written 0600 under `~/kreditozrouti/mysql-lts-move/`):

| Command    | What it does                                                                                                                                                                                                                                          |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rehearse` | Any time, with production running. Dumps (`--single-transaction`, all rows, routines, events, triggers), loads into a scratch 9.7 volume, compares every table, prints the load time, removes the scratch volume.                                     |
| `cutover`  | Requires the writers stopped. Same dump and load into the real new volume, then per-table `COUNT(*)` and `CHECKSUM TABLE ... EXTENDED` on both servers; stops with a diff and a non-zero exit on any difference. The 9.7 server is shut down cleanly. |
| `discard`  | Removes the new volume (after a failed cutover or a rollback). Never touches the old one.                                                                                                                                                             |

## Steps (maintenance window; the API, web, scraper and MCP are down from step 3 to step 5)

```bash
# VPS as deploy, in a checkout of the merged branch
proj=kreditozrouti
c() { docker ps -q --filter "label=com.docker.compose.project=$proj" --filter "label=com.docker.compose.service=$1"; }
```

1. [ ] Fresh pinned backup and a green drill: `sudo deployment/toolkit backup run --pinned` and the latest **Backup Verify**.
2. [ ] Rehearse, with production running: `bash deployment/production/mysql-lts-move.sh rehearse`. Note the load time.
3. [ ] Merge the pull request that pins 9.7. The merge to `main` starts **Deploy**, which refuses to replace the running MySQL
       ("stable data image differs") and stops before changing the host; nothing changes. If you deploy by `ref`, wait to run Deploy until step 5.
4. [ ] Stop the writers (`docker stop -t 60 $(c web)`, then `api`, `mcp`, `scraper`) and run
       `bash deployment/production/mysql-lts-move.sh cutover`. Check: exit 0 and `N tables identical`. The script ends by stopping and removing the old `mysql` container
       (the toolkit refuses a Deploy while a data container runs another image) and writes the old image and volume to
       `~/kreditozrouti/mysql-lts-move/cutover-rollback.txt`; the old volume stays.
5. [ ] **Deploy** with `mode=promote` (or the matching mode for your release). The toolkit starts MySQL 9.7 on the prepared volume; the API
       applies no migration. Check: `docker exec "$(c mysql)" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -N -e "select version()"'`
       prints `9.7.4`; `curl -fsS https://kreditozrouti.cz/api/ready`; one scraper job runs.
6. [ ] A new pinned backup on 9.7 and a green drill (the drill restores into the image in the production Compose file, now 9.7).
7. [ ] Keep `~/kreditozrouti/mysql-lts-move/` and the old volume for 14 days, then `rm` the dumps. Remove the old volume
       (`docker volume rm kreditozrouti-mysql-volume-prod`) only after that, as an owner decision.

## Rollback

- **Before step 5:** nothing changed on the host but the stopped writers. Start them again (`docker start`), optionally `discard`.
- **After step 5, writes made on 9.7 are lost:** use **Rollback** `operation=rollback`, `release_id=previous`. The previous snapshot names the old volume and the 26.x
  image (also in `cutover-rollback.txt`), both intact; remove the 9.7 `mysql` container first (`docker stop` and `docker rm`), so the old data comes back as of step 4. A toolkit image rollback alone is never enough if the volumes are mixed up, so check
  `docker inspect` shows `kreditozrouti-mysql-volume-prod` after it.
- **After step 5, keeping 9.7 writes:** stop the writers, dump 9.7 (`mysqldump --single-transaction --routines --events --triggers --hex-blob`),
  roll back, load the dump into the old server. A 9.7 dump into a 26.x server is the upgrade direction and supported.

## Redis 8.10.1 to 8.10.5 (separate, after the MySQL move)

The production pin moved from `8.10.1` to `8.10.5` in the dependency upgrade release. The toolkit refuses to replace a running data container whose image differs, so the
patch upgrade needs an operator step: take a fresh pinned backup, deploy the pin `redis:8.10.5-alpine@sha256:2a58d42216369bf49c5054fd0c6dd01586c1805f84af3ec93a3bcb88f8d119cd`
(same AOF format within 8.10), then on the VPS `docker stop -t 60 "$(c redis)" && docker rm "$(c redis)"` (the volume stays) and run **Deploy**,
which creates the new container on the existing AOF volume. Check `redis-cli info server`, `/api/ready`, and the share and calendar keys. Rollback: the same steps with the old pin.
Local Compose already runs 8.10.5.
