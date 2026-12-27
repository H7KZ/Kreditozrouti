#!/usr/bin/env bash
set -Eeuo pipefail

# ==============================================================================
# Script Name: restore.sh
# Description: Loads a fetched backup into the running production containers. Works on a new server, on one with damaged
#              data, and again after an interrupted attempt.
#
#              mysql <dump.sql>   Stops api, mcp and scraper, replaces the whole database with the dump, starts them again.
#                                 Everything written since the backup is gone. Older dumps, which also set the server's
#                                 transaction history, load too: that statement is left out.
#              redis <dump.rdb>   Copies the share and calendar links (never queues, cache or counters) into the running
#                                 Redis and checks that they are all there and written to disk.
#
# Run as: the deploy user on the VPS (needs `docker`), from a checkout. Reads the passwords from the running containers.
# Runbook: docs/runbooks/backups.md. Rehearsed by scripts/restore-rehearsal.mjs.
# Files: ~/.restore-<project>.stopped lists the containers a restore has stopped and not started yet, so that the next attempt starts them too.
# Env (optional): BACKUP_COMPOSE_PROJECT (kreditozrouti)
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR

# shellcheck source=deployment/vendor/toolkit/log.sh
source "$SCRIPT_DIR/../vendor/toolkit/log.sh"
# shellcheck source=deployment/backup/components.sh
source "$SCRIPT_DIR/components.sh"

SCRATCH=''
cleanup() {
    [[ -z "$SCRATCH" ]] || docker rm -f "$SCRATCH" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# Copies the dump without the statement that sets the server's transaction history. It can span several lines.
without_gtid() {
    sed -e '/^SET @@GLOBAL.GTID_PURGED=/{' -e ':next' -e '/;$/d' -e 'N' -e 'b next' -e '}' "$1"
}

restore_mysql() {
    local dump="$1" id database writers service started id_stopped stopped="$HOME/.restore-$BACKUP_COMPOSE_PROJECT.stopped"
    [[ "$(tail -n 1 "$dump")" == '-- Dump completed'* ]] || die "$dump is not a complete dump (its last line is missing); nothing was changed"
    id="$(_container "$BACKUP_COMPOSE_PROJECT" mysql)"
    database="$(docker exec "$id" sh -c 'printf %s "$MYSQL_DATABASE"')"
    grep -qm1 "^USE \`$database\`;" "$dump" || die "$dump does not hold the database $database; nothing was changed"

    # Those of an attempt that broke halfway come first. A container somebody stopped on purpose is in neither list and stays stopped.
    writers=()
    if [[ -f "$stopped" ]]; then
        while IFS= read -r id_stopped; do
            ! docker inspect "$id_stopped" >/dev/null 2>&1 || writers+=("$id_stopped")
        done <"$stopped"
    fi
    for service in api mcp scraper; do
        mapfile -t -O "${#writers[@]}" writers < <(docker ps -q --filter "label=com.docker.compose.project=$BACKUP_COMPOSE_PROJECT" --filter "label=com.docker.compose.service=$service")
    done
    if ((${#writers[@]} > 0)); then
        printf '%s\n' "${writers[@]}" | sort -u >"$stopped"
        log_step 'stopping api, mcp and scraper'
        docker stop "${writers[@]}" >/dev/null
    fi

    log_step "replacing the database $database"
    started=$SECONDS
    # Dropped as a whole: a table that is newer than the backup would stay otherwise, and the migration that creates it runs again.
    # shellcheck disable=SC2016 # the backticks quote the name in SQL
    { printf 'DROP DATABASE IF EXISTS `%s`;\n' "$database" && without_gtid "$dump"; } |
        docker exec -i "$id" sh -ceu 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysql --user=root' ||
        die 'loading stopped halfway, the database is incomplete; api, mcp and scraper stay stopped. Fix the cause and run this again'
    log_ok "loaded in $((SECONDS - started)) s, courses: $(docker exec "$id" sh -ceu 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysql --user=root --skip-column-names --execute="SELECT COUNT(*) FROM insis_courses" "$MYSQL_DATABASE"')"

    if ((${#writers[@]} > 0)); then
        docker start "${writers[@]}" >/dev/null
        rm -f "$stopped"
        log_ok 'started api, mcp and scraper'
    fi
}

# target_redis: redis-cli on the running Redis, commands from stdin. The password goes by environment, not argv.
target_redis() {
    REDISCLI_AUTH="$TARGET_PASSWORD" docker exec -i -e REDISCLI_AUTH "$TARGET" redis-cli
}

restore_redis() {
    local dump="$1" network name keys copied stored
    [[ "$(head -c 5 "$dump")" == REDIS ]] || die "$dump is not a Redis dump; nothing was changed"
    TARGET="$(_container "$BACKUP_COMPOSE_PROJECT" redis)"
    TARGET_PASSWORD="$(_redis_password "$TARGET")"
    name="$(docker inspect --format '{{.Name}}' "$TARGET")"
    network="$(docker inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$TARGET" | head -n 1)"

    # The dump goes in through stdin, so neither its owner nor its mode matters to the server in the container.
    log_step 'opening the dump in a scratch Redis'
    SCRATCH="restore-redis-$$"
    docker run -d --name "$SCRATCH" --network "$network" --entrypoint sh "$(docker inspect --format '{{.Config.Image}}' "$TARGET")" -c \
        'until [ -f /tmp/complete ]; do sleep 0.2; done; exec redis-server --appendonly no --save "" --dir /tmp --dbfilename dump.rdb' >/dev/null
    docker exec -i "$SCRATCH" sh -c 'cat >/tmp/dump.rdb && touch /tmp/complete' <"$dump"
    for _ in $(seq 1 60); do
        [[ "$(docker exec "$SCRATCH" redis-cli ping 2>/dev/null)" != PONG ]] || break
        [[ "$(docker inspect --format '{{.State.Running}}' "$SCRATCH")" == true ]] || die "the scratch Redis cannot read $dump: $(docker logs "$SCRATCH" 2>&1 | tail -n 3)"
        sleep 1
    done

    keys="$(docker exec "$SCRATCH" redis-cli --scan | durable_keys)"
    [[ -n "$keys" ]] || die 'the dump holds no share or calendar link; nothing was changed'
    log_step "copying $(wc -l <<<"$keys") links"
    # MIGRATE keeps the time a link has left. Batches keep the server responsive.
    copied="$(xargs -n 100 <<<"$keys" |
        while IFS= read -r batch; do printf 'MIGRATE %s 6379 "" 0 10000 COPY REPLACE AUTH "%s" KEYS %s\n' "${name#/}" "$TARGET_PASSWORD" "$batch"; done |
        docker exec -i "$SCRATCH" redis-cli | sed '/^$/d')"
    ! grep -vq '^OK$' <<<"$copied" || die "copying failed: $(grep -v '^OK$' <<<"$copied" | head -n 1)"

    # A Redis with append-only files that did not write them starts empty the next time, without an error.
    stored="$(xargs -n 100 <<<"$keys" | sed 's/^/EXISTS /' | target_redis | awk '{ sum += $1 } END { print sum }')"
    ((stored == $(wc -l <<<"$keys"))) || die "only $stored of $(wc -l <<<"$keys") links are in the running Redis"
    [[ "$(echo 'WAITAOF 1 0 10000' | target_redis | head -n 1)" == 1 ]] || die 'the links are in memory, but Redis did not confirm that they are on disk'
    log_ok "$stored links are in the running Redis and on disk"
}

main() {
    [[ $# -eq 2 ]] || die 2 'usage: restore.sh mysql|redis <file>'
    [[ -s "$2" ]] || die 2 "no such file or empty: $2"
    case "$1" in
        mysql) restore_mysql "$2" ;;
        redis) restore_redis "$2" ;;
        *) die 2 'usage: restore.sh mysql|redis <file>' ;;
    esac
}

main "$@"
