# Backups

Use this to set up backups on a server, to check that they work, and to restore from them. Backups are plain encrypted
dumps in the host's Object-Locked Backblaze B2 bucket (variable `BACKUP_BUCKET`, shared by every repository on the host,
objects under `kreditozrouti/`), made by the pinned toolkit
(`deployment/toolkit backup`). The pipeline, host setup and debugging are Toolkit mechanics:
[Toolkit backups guide](https://github.com/H7KZ/Toolkit/tree/main/docs/backups.md). This page covers what is specific to
this repository. What to back up is declared in [`deployment/backup/components.sh`](../../deployment/backup/components.sh);
the schedule is `BACKUP_AT` in [`deployment/toolkit.conf`](../../deployment/toolkit.conf).

## What is backed up

| Component | Source                     | Drill (`BACKUP_DRILL`)                                         |
| --------- | -------------------------- | -------------------------------------------------------------- |
| `mysql`   | `mysqldump --databases`    | `mysql`, image from `production/docker-compose.production.yml` |
| `redis`   | whole RDB over replication | `redis`, plus a count of the share and calendar links          |

Schedule (UTC, minute :35 so repositories sharing a host do not collide): every component every four hours at 00, 04, 08,
12, 16 and 20 h into `daily/`; the first run of each UTC Sunday also fills `weekly/`. A capture holds only this repository's lock (waits up to 30
minutes), never the host lock, and releases it before uploading. Object Lock gives a 14-day detection budget.

Not in backups: the Studolog ratings (we may keep them for a week only; the api fetches them again) and secrets (`.env` values, API tokens, mail credentials, B2 keys, the age identity). Restore the secrets from GitHub
secrets and the offline recovery kit ([Secrets and config](secrets-and-config.md)).

## Set up

Nothing by hand on the VPS. Once for every repository on the host (laptop): the bucket and B2 keys
(Infrastructure's `deployment/backup/provision-b2.sh setup`), an age key pair and a Healthchecks project, then the Toolkit's
`python3 scripts/setup-secrets.py --apply` sets this repository's backup and alert secrets
([Secrets and config](secrets-and-config.md)) and creates the checks `kreditozrouti-backup`, `kreditozrouti-backup-freshness`
and `kreditozrouti-backup-drill`. Steps:
[Toolkit backups guide](https://github.com/H7KZ/Toolkit/tree/main/docs/backups.md#set-up-owner-once-for-all-repositories).

The **Host Sync** workflow (also the first job of every deploy) renders `/etc/toolkit/kreditozrouti.env` from those secrets,
installs the units and runs `backup setup`: one full backup, then the timer `toolkit-kreditozrouti-backup.timer` is enabled. A
failing first backup fails Host Sync and blocks deploys until fixed. Never put the age private key, a reader key or an admin
key on the VPS.

## GitHub verification

`backup-verify.yml` (**Backup Verify**) runs `backup check` daily (newest object per component exists, is fresh and above its
size floor) and `backup drill` weekly (restore every component into throwaway containers), on a GitHub runner, never on the
VPS. Run it manually with `check=freshness`, `drill` or `both`. It needs the repository variable `BACKUP_BUCKET` and the
secrets `BACKUP_B2_READER_KEY_ID`, `BACKUP_B2_READER_KEY`, `BACKUP_AGE_IDENTITY` and `HC_PING_KEY` (all set by
`setup-secrets.py`). A workflow that stops running alerts through its missing Healthchecks ping.

## Drill

A full restore rehearsal on a machine with Docker, the age identity and a reader key (never the VPS):

```bash
export BACKUP_BUCKET=<the host's bucket> BACKUP_B2_KEY_ID=<reader id> BACKUP_B2_KEY=<reader key>   # reads kreditozrouti/
export BACKUP_AGE_IDENTITY=/path/to/age-identity.txt
sudo TOOLKIT_DIRECT=1 bash deployment/toolkit backup install-tools     # once: age, rclone, zstd
bash deployment/toolkit backup drill                                   # every component; or: drill mysql
```

Record how long it takes: that is your recovery time.

## Restore

Restoring is never automatic. Fetch on a trusted machine, copy the files to the server, load them into the running
production containers.

```bash
# local: fetch (same environment variables as the drill)
bash deployment/toolkit backup list mysql
bash deployment/toolkit backup fetch mysql -o mysql.sql
bash deployment/toolkit backup fetch redis -o dump.rdb
bash deployment/toolkit backup fetch mysql --at 2026-10-12T04:00:00Z -o mysql.sql     # newest at or before a time
bash deployment/toolkit backup fetch redis --tier weekly -o dump.rdb
bash deployment/toolkit backup fetch mysql --tier pinned -o mysql.sql                # a migration capture (backup run --pinned)
scp mysql.sql dump.rdb deploy@<host>:/tmp/                                 # data leaves your machine: delete afterwards
```

After an attack on the writer key, read pre-attack object versions with `--version-at <time before the attack>` (inside the
14-day lock window). If an outage outlasts 14 days, copy the last good set to `pinned/` with the admin key before it ages out.

Then, on the VPS, from a [checkout on the server](rollback-and-recovery.md#a-checkout-on-the-server). Both commands work on a new server, on a running one with
damaged data, and again after an interrupted attempt; they read the passwords from the running containers.

```bash
# VPS as deploy, in ~/kreditozrouti-recovery
bash deployment/backup/restore.sh mysql /tmp/mysql.sql
bash deployment/backup/restore.sh redis /tmp/dump.rdb
shred -u /tmp/mysql.sql /tmp/dump.rdb
```

Delete the files only after both commands ended with `ok`.

### MySQL

[`restore.sh mysql`](../../deployment/backup/restore.sh) stops `api`, `mcp` and `scraper`, replaces the whole database with
the dump and starts them again. Everything written since the backup is gone, tables of a newer release included; the api
creates those again when it starts. A file that is cut off or belongs to another database is refused before anything
changes. If loading stops halfway, the writers stay stopped: fix the cause and run the command again.

Backups made before `--set-gtid-purged=OFF` was added to `components.sh` also set the server's transaction history. A
server with a history of its own refuses that (`ERROR 3546 ... GTID_PURGED`), so such a dump cannot be loaded twice or into
a running server by hand. `restore.sh` leaves the statement out. Without the script, do the same:

```bash
sed -e '/^SET @@GLOBAL.GTID_PURGED=/{' -e ':next' -e '/;$/d' -e 'N' -e 'b next' -e '}' mysql.sql > mysql-without-gtid.sql
```

The Umami database is no longer backed up here: it belongs to the shared observability stack and is backed up (with a drill) by the Infrastructure repository.

### Redis: only the share and calendar links

The RDB holds everything, including queues, cache and counters, which must not come back.
[`restore.sh redis`](../../deployment/backup/restore.sh) opens it in a scratch Redis and copies only `share:<id>` and
`ical:<id>` into the running one, with the time each link has left. It ends with `ok` only when the running Redis holds as
many links as the dump and has confirmed that they are on disk. After a restore into an empty Redis restart the api
containers one by one: only a starting api writes the job schedules, and without them nothing is scraped.

Never put `dump.rdb` into the volume of the production Redis. Production uses append-only files, and such a server ignores
the RDB: when its `appendonlydir` is missing it starts empty, without an error. The same happens after a damaged volume, so
after every start of Redis on a new or repaired volume count the links, and restore them when the number is far too low:

```bash
# VPS as deploy
redis="$(docker ps -q --filter label=com.docker.compose.project=kreditozrouti --filter label=com.docker.compose.service=redis)"
read -rs REDISCLI_AUTH && export REDISCLI_AUTH
docker exec -e REDISCLI_AUTH "$redis" redis-cli --scan | grep -cE '^(share|ical):[A-Za-z0-9_-]+$'
```

## Rehearsal

`pnpm rehearse:restore` ([script](../../scripts/restore-rehearsal.mjs)) runs all of the above on a machine with Docker and
Bash, without a real backup and without secrets. It fills a throwaway MySQL and Redis with the images and settings of
production, backs them up with `components.sh`, destroys the data and restores it with `restore.sh`: into the running
servers, twice in a row, from a dump that sets the transaction history, and into new servers after both volumes are lost. Each time
it compares the row counts, opens a share link made before the loss and checks that everything survives a restart. Run it
after a change to `components.sh`, `restore.sh` or the MySQL and Redis images. The drill above proves that the real backups
can be fetched, decrypted and loaded; this proves the procedure.

Two runs on a busy developer PC with 2,200 courses, 750 plans and 2,001 links (45 MB of SQL):

| Step                                | Time    |
| ----------------------------------- | ------- |
| Back up MySQL                       | 1 s     |
| Back up Redis                       | 6 s     |
| Start new, empty servers            | 12-15 s |
| First start of the api (migrations) | 9-12 s  |
| Restore MySQL                       | 10-36 s |
| Restore Redis                       | 5-16 s  |

Add the time to fetch and copy the files, and to rebuild the host if it is gone ([Fresh server](fresh-server.md)).

## Moving to another host

Capture a final copy on the old host (`bash deployment/toolkit backup run --pinned`, from a
[checkout on the server](rollback-and-recovery.md#a-checkout-on-the-server)) and restore it on the new one as above (`--tier pinned`). Moving every repository of a shared host follows Infrastructure's
[migrate-host runbook](https://github.com/H7KZ/Infrastructure/tree/main/docs/runbooks/migrate-host.md).

## Verify

On the laptop, with the reader key of the [drill](#drill), `bash deployment/toolkit backup list` shows fresh objects for both
components. **On the VPS the same command prints nothing, also when all is well**: its key can only write. Do not run
`backup check` there: it finds nothing and reports a failure to Healthchecks (a **Backup Verify** with `check=freshness` clears it). On the VPS `deployment/toolkit doctor` names the last successful scheduled backup. `systemctl list-timers 'toolkit-kreditozrouti-*'`
lists the backup timer, Healthchecks received the last ping,
**Backup Verify** is green, and after a restore `curl -fsS https://kreditozrouti.cz/api/health` passes and a course search
returns data.
