#!/usr/bin/env bash
# Kreditozrouti backup component list, sourced by `deployment/toolkit backup` (declared as
# BACKUP_COMPONENTS in deployment/toolkit.conf; `toolkit install` copies it for the root units).
#
# Each component is one file: produce_<name with _> writes the plaintext to stdout, the toolkit
# pipes it through zstd and age and uploads it. A producer must exit non-zero on any failure.
# BACKUP_DRILL says how `toolkit backup drill` restores a component; drill_check_<name with _>
# adds a repository-specific check. See https://github.com/H7KZ/Toolkit/tree/main/docs/backups.md
# shellcheck disable=SC2034 # arrays are read by the toolkit

declare -gA BACKUP_EXT BACKUP_PAUSE BACKUP_MIN_BYTES BACKUP_DRILL

BACKUP_COMPONENTS=(mysql redis)
BACKUP_DEFAULT_MIN_BYTES=300
BACKUP_EXT["mysql"]=sql
BACKUP_EXT["redis"]=rdb
BACKUP_MIN_BYTES["mysql"]=800
# <kind> <Compose file whose image the drill restores into>
BACKUP_DRILL["mysql"]="mysql deployment/production/docker-compose.production.yml"
BACKUP_DRILL["redis"]="redis deployment/production/docker-compose.production.yml"

# The rehearsal (scripts/restore-rehearsal.mjs) backs up a throwaway copy with these same functions.
BACKUP_COMPOSE_PROJECT="${BACKUP_COMPOSE_PROJECT:-kreditozrouti}"

# Exactly one running container for a Compose project/service, found by label (names are not fixed).
_container() {
  local ids
  ids="$(docker ps --filter "label=com.docker.compose.project=$1" --filter "label=com.docker.compose.service=$2" --format '{{.ID}}')"
  [[ -n "$ids" && "$ids" != *$'\n'* ]] || {
    echo "expected exactly one running container for $1/$2" >&2
    return 1
  }
  printf '%s\n' "$ids"
}

# The root password is read from the container's own environment, never passed on a command line.
#
# --set-gtid-purged=OFF: otherwise the dump sets the server's transaction history, which MySQL refuses on every server that
# has a history, so it could be loaded only once and only into a new server.
#
# Studolog ratings are left out: we may keep them for a week, backups live longer, and the api fetches them again. The empty
# table is in the dump, because the migration that creates it counts as done after a restore.
produce_mysql() {
  local id
  id="$(_container "$BACKUP_COMPOSE_PROJECT" mysql)" || return 1
  docker exec "$id" sh -ceu '
    export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"
    dump() { mysqldump --user=root --single-transaction --set-gtid-purged=OFF --hex-blob --no-tablespaces --default-character-set=utf8mb4 "$@"; }
    dump --routines --events --triggers --ignore-table="$MYSQL_DATABASE.studolog_ratings" --databases "$MYSQL_DATABASE"
    ratings="$(mysql --user=root --skip-column-names --execute="SHOW TABLES LIKE \"studolog_ratings\"" "$MYSQL_DATABASE")"
    if [ -n "$ratings" ]; then dump --no-data "$MYSQL_DATABASE" "$ratings"; fi
  '
}

# Redis rewrites its process title, so the password is read from the container: from its start command (--requirepass) or
# from the variable that redis-cli reads. A deploy never recreates Redis, so both forms can be running.
_redis_password() {
  local password
  password="$(docker inspect --format '{{range .Config.Cmd}}{{.}}{{"\n"}}{{end}}' "$1" | sed -n '/^--requirepass$/{n;p}')"
  [[ -n "$password" ]] || password="$(docker exec "$1" printenv REDISCLI_AUTH)" || {
    echo 'cannot find the Redis password in the container' >&2
    return 1
  }
  printf '%s\n' "$password"
}

# Whole RDB over the replication protocol. The password is handed over by environment, not argv. A restore copies only the
# share and calendar links into the running Redis (restore.sh).
produce_redis() {
  local id password
  id="$(_container "$BACKUP_COMPOSE_PROJECT" redis)" || return 1
  password="$(_redis_password "$id")" || return 1
  REDISCLI_AUTH="$password" docker exec -e REDISCLI_AUTH "$id" redis-cli --rdb -
}

# Reads key names, writes those that a restore brings back. Request counters share the prefixes (share:ip:<address>) and are
# not links.
durable_keys() {
  grep -E '^(share|ical):[A-Za-z0-9_-]+$' || true
}

# Drill: report how many links came back (the default check already requires a non-empty database). Gets the throwaway
# container name.
drill_check_redis() {
  local durable
  durable="$(docker exec "$1" redis-cli --scan | durable_keys | wc -l)"
  printf 'drill: redis durable_keys=%s\n' "$durable" >&2
}
