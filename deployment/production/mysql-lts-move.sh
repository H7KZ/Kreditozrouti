#!/usr/bin/env bash
set -Eeuo pipefail

# ==============================================================================
# Script Name: mysql-lts-move.sh
# Description: Moves the production database from the MySQL 26.x Innovation line to the 9.7 LTS line. MySQL cannot open a
#              26.x data directory with 9.7, so the data moves as a full logical dump (every row, routines, events,
#              triggers) into a NEW empty volume. The old volume is never written, never removed: it is the rollback.
#
#              rehearse   Online and read-only for the source: dump, load into a scratch volume, compare, delete the
#                         scratch volume. Prints the load time (the length of the real window). Safe at any time.
#              cutover    The real move. Requires the writers stopped (only mysql, redis, adminer, redisinsight of the
#                         project may run). Dumps, loads into the new volume, compares per-table row counts and
#                         CHECKSUM TABLE EXTENDED between the old server and the 9.7 server, then shuts the 9.7 server
#                         down cleanly and stops and removes the OLD mysql container (volume kept), because the toolkit
#                         refuses to replace a data container whose image differs. The deploy of the 9.7 pin then starts it on that volume.
#              discard    Removes the new volume (after a failed cutover, or after a rollback). The old volume stays.
#
# Run as: the deploy user on the VPS (needs `docker`). Reads the root password from the running source container, never
#         from the command line; the dump is a plaintext copy of production data, written 0600 under $DUMP_DIR.
# Usage:  bash deployment/production/mysql-lts-move.sh rehearse|cutover|discard
# Runbook: docs/runbooks/mysql-lts-move.md
# Env (all optional): PROJECT (kreditozrouti), NEW_VOLUME, DUMP_DIR, MYSQL_IMAGE (default: the pin in the production Compose file)
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR

# shellcheck source=deployment/vendor/toolkit/log.sh
source "$SCRIPT_DIR/../vendor/toolkit/log.sh"

PROJECT="${PROJECT:-kreditozrouti}"
NEW_VOLUME="${NEW_VOLUME:-kreditozrouti-mysql-lts-volume-prod}"
DUMP_DIR="${DUMP_DIR:-$HOME/kreditozrouti/mysql-lts-move}"
readonly PROJECT NEW_VOLUME DUMP_DIR

if [[ -z "${MYSQL_IMAGE:-}" ]]; then
    MYSQL_IMAGE="$(grep -Eo 'image: *mysql:[^ ]+' "$SCRIPT_DIR/docker-compose.production.yml" | head -1 | sed -E 's/image: *//')"
fi
readonly MYSQL_IMAGE
[[ -n "$MYSQL_IMAGE" ]] || die 1 'cannot read the mysql image pin from docker-compose.production.yml'

LOADER="${PROJECT}-mysql-lts-loader"
readonly LOADER
ENV_FILE=''
SRC=''
SCRATCH_VOLUME=''

cleanup() {
    [[ -z "$ENV_FILE" ]] || rm -f -- "$ENV_FILE"
    docker rm -f "$LOADER" >/dev/null 2>&1 || true
    # A rehearsal's volume is always removed, also after a failure; a cutover's is kept for inspection (run discard).
    [[ -z "$SCRATCH_VOLUME" ]] || docker volume rm "$SCRATCH_VOLUME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

container_of() {
    local ids
    ids="$(docker ps --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.service=$1" --format '{{.ID}}')"
    [[ -n "$ids" && "$ids" != *$'\n'* ]] || die 1 "expected exactly one running container for $PROJECT/$1"
    printf '%s\n' "$ids"
}

# sql <container> <statement>: tab-separated rows, root password from the container's own environment.
sql() {
    docker exec "$1" sh -ceu 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysql -h127.0.0.1 -uroot -N -B -e "$1"' _ "$2" </dev/null
}

# fingerprint <container> <database>: one line per table, "table<TAB>rows<TAB>checksum".
fingerprint() {
    local container="$1" database="$2" table
    while IFS= read -r table; do
        [[ -n "$table" ]] || continue
        printf '%s\t%s\t%s\n' "$table" \
            "$(sql "$container" "SELECT COUNT(*) FROM \`$database\`.\`$table\`")" \
            "$(sql "$container" "CHECKSUM TABLE \`$database\`.\`$table\` EXTENDED" | cut -f2)"
    done < <(sql "$container" "SELECT table_name FROM information_schema.tables WHERE table_schema='$database' AND table_type='BASE TABLE' ORDER BY table_name")
}

# Starts the 9.7 loader on <volume>, networkless, with the source's MYSQL_* credentials.
start_loader() {
    local volume="$1"
    ENV_FILE="$(mktemp)"
    chmod 600 "$ENV_FILE"
    docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$SRC" | grep -E '^MYSQL_(USER|PASSWORD|ROOT_PASSWORD|DATABASE)=' >"$ENV_FILE"
    docker rm -f "$LOADER" >/dev/null 2>&1 || true
    docker run -d --name "$LOADER" --network none --env-file "$ENV_FILE" -v "$volume:/var/lib/mysql" \
        "$MYSQL_IMAGE" --skip-name-resolve --innodb_buffer_pool_size=256M >/dev/null
    for _ in $(seq 1 90); do
        if docker exec "$LOADER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -h127.0.0.1 -uroot -N -e "SELECT 1"' >/dev/null 2>&1; then
            return 0
        fi
        sleep 2
    done
    docker logs "$LOADER" 2>&1 | tail -20 >&2
    die 1 'the 9.7 loader did not become ready'
}

stop_loader() {
    docker stop -t 120 "$LOADER" >/dev/null
    docker rm "$LOADER" >/dev/null
}

move() {
    local volume="$1" mode="$2" database dump started finished
    SRC="$(container_of mysql)"
    database="$(docker exec "$SRC" sh -c 'printf %s "$MYSQL_DATABASE"')"
    [[ "$database" =~ ^[A-Za-z0-9_]+$ ]] || die 1 'unexpected MYSQL_DATABASE'

    mkdir -p "$DUMP_DIR"
    chmod 700 "$DUMP_DIR"
    umask 077
    dump="$DUMP_DIR/$mode-$(date -u +%Y%m%dT%H%M%SZ).sql"

    log_step "source: $(sql "$SRC" 'SELECT VERSION()') -> target image $MYSQL_IMAGE"
    docker volume inspect "$volume" >/dev/null 2>&1 && die 1 "volume $volume already exists; run '$0 discard' first"

    log_step "dump of $database (all rows) to $dump"
    docker exec "$SRC" sh -ceu 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysqldump -h127.0.0.1 -uroot "$@"' _ \
        --single-transaction --quick --routines --events --triggers --hex-blob --no-tablespaces --set-gtid-purged=OFF \
        --default-character-set=utf8mb4 "$database" >"$dump"
    grep -q '^-- Dump completed' < <(tail -n 1 "$dump") || die 1 'the dump is incomplete (no "Dump completed" trailer)'
    log_ok "dump written ($(du -h "$dump" | cut -f1))"

    log_step "loading into the new volume $volume"
    docker volume create "$volume" >/dev/null
    [[ "$mode" != rehearse ]] || SCRATCH_VOLUME="$volume"
    start_loader "$volume"
    log_info "9.7 server: $(sql "$LOADER" 'SELECT VERSION()')"
    started="$(date +%s)"
    docker exec -i "$LOADER" sh -ceu 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysql -h127.0.0.1 -uroot --default-character-set=utf8mb4 "$MYSQL_DATABASE"' <"$dump"
    finished="$(date +%s)"
    log_ok "loaded in $((finished - started)) s"

    log_step 'comparing per-table row counts and CHECKSUM TABLE EXTENDED (old server vs 9.7)'
    fingerprint "$SRC" "$database" >"$DUMP_DIR/$mode-source.tsv"
    fingerprint "$LOADER" "$database" >"$DUMP_DIR/$mode-target.tsv"
    if ! diff -u "$DUMP_DIR/$mode-source.tsv" "$DUMP_DIR/$mode-target.tsv"; then
        stop_loader || true
        die 1 'row counts or checksums differ; nothing was switched (the old volume is untouched). Run discard, then investigate'
    fi
    log_ok "$(wc -l <"$DUMP_DIR/$mode-source.tsv") tables identical"
    log_info "migrations recorded: source $(sql "$SRC" "SELECT COUNT(*) FROM \`$database\`.kysely_migration"), 9.7 $(sql "$LOADER" "SELECT COUNT(*) FROM \`$database\`.kysely_migration")"

    stop_loader
    if [[ "$mode" == rehearse ]]; then
        log_ok 'rehearsal passed; scratch volume removed on exit'
    else
        # The toolkit refuses to replace a running stable data container with a different image, so the old container must be gone
        # before Deploy. Record what rollback needs first; the old volume is only detached, never removed.
        {
            printf 'container_image=%s\n' "$(docker inspect --format '{{.Config.Image}}' "$SRC")"
            printf 'container_image_id=%s\n' "$(docker inspect --format '{{.Image}}' "$SRC")"
            printf 'old_volumes=%s\n' "$(docker inspect --format '{{range .Mounts}}{{if eq .Type "volume"}}{{.Name}} {{end}}{{end}}' "$SRC")"
            printf 'new_volume=%s\n' "$volume"
        } >"$DUMP_DIR/cutover-rollback.txt"
        log_info "recorded old image and volume in $DUMP_DIR/cutover-rollback.txt"
        docker stop -t 120 "$SRC" >/dev/null
        docker rm "$SRC" >/dev/null
        log_ok "old mysql container removed (its volume is kept); cutover data ready in $volume"
        log_info 'next: merge the pull request that pins mysql 9.7 and run Deploy (mode promote), then follow docs/runbooks/mysql-lts-move.md'
    fi
}

main() {
    local command="${1:-}"
    case "$command" in
        rehearse)
            move "$NEW_VOLUME-rehearsal" rehearse
            ;;
        cutover)
            local running
            running="$(docker ps --filter "label=com.docker.compose.project=$PROJECT" --format '{{.Label "com.docker.compose.service"}}' | grep -vxE 'mysql|redis|adminer|redisinsight' || true)"
            [[ -z "$running" ]] || die 1 "stop the writers first; still running: $(tr '\n' ' ' <<<"$running")"
            move "$NEW_VOLUME" cutover
            ;;
        discard)
            docker volume inspect "$NEW_VOLUME" >/dev/null 2>&1 || die 1 "no volume $NEW_VOLUME"
            docker volume rm "$NEW_VOLUME" >/dev/null
            log_ok "removed $NEW_VOLUME (the old 26.x volume was never touched)"
            ;;
        *)
            die 2 'usage: mysql-lts-move.sh rehearse|cutover|discard'
            ;;
    esac
}

main "$@"
