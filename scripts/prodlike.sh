#!/usr/bin/env bash
# Runs copies of docker-compose.prodlike.yml side by side. Each copy has a name and a slot (0-9) that sets its ports.
#
#   scripts/prodlike.sh build                    build the images from this checkout (tag: PRODLIKE_TAG, default local)
#   scripts/prodlike.sh up <name> <slot> [dump]  start a copy and wait; loads the SQL dump into an empty database first
#   scripts/prodlike.sh compose <name> <slot> .. any docker compose command on that copy
#   scripts/prodlike.sh down <name> <slot>       remove the copy and its volumes
#
# Slot 0 serves the site on http://localhost:46080, MySQL on 46306, Redis on 46380; slot 1 adds 1 to each, and so on.
set -euo pipefail

SCRIPT_NAME=prodlike
log() { echo "[$SCRIPT_NAME] $*"; }
log_success() { echo "[$SCRIPT_NAME] OK: $*"; }
log_error() { echo "[$SCRIPT_NAME] ERROR: $*" >&2; }

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

# The working directory of the compose file would load the developer's own env file, so an empty one is passed instead.
compose() { docker compose --env-file /dev/null -f "$ROOT/docker-compose.prodlike.yml" "$@"; }

select_copy() {
    local name=${1:?name} slot=${2:?slot}
    [[ $slot =~ ^[0-9]$ ]] || {
        log_error "slot must be 0-9"
        exit 1
    }
    export PRODLIKE_PROJECT="kreditozrouti-prodlike-$name"
    export PRODLIKE_PORT=$((46080 + slot)) PRODLIKE_MYSQL_PORT=$((46306 + slot)) PRODLIKE_REDIS_PORT=$((46380 + slot))
}

load_dump() {
    local dump=$1 tables
    compose up -d --wait mysql
    tables=$(compose exec -T -e MYSQL_PWD=root mysql mysql -uroot -N -e "select count(*) from information_schema.tables where table_schema='kreditozrouti'" | tr -d '\r')
    if [[ $tables != 0 ]]; then
        log "the database already has $tables tables, the dump is skipped"
        return
    fi
    log "loading $dump"
    compose exec -T -e MYSQL_PWD=root mysql mysql -uroot kreditozrouti <"$dump"
}

command=${1:-}
shift || true

case "$command" in
    build)
        export PRODLIKE_PROJECT=kreditozrouti-prodlike-build
        compose build "$@"
        log_success "images built as kreditozrouti-prodlike/*:${PRODLIKE_TAG:-local}"
        ;;
    up)
        select_copy "${1:-}" "${2:-}"
        [[ -z ${3:-} ]] || load_dump "$3"
        compose up -d --wait --no-build
        log_success "http://localhost:$PRODLIKE_PORT (MySQL $PRODLIKE_MYSQL_PORT, Redis $PRODLIKE_REDIS_PORT)"
        ;;
    compose)
        select_copy "${1:-}" "${2:-}"
        shift 2
        compose "$@"
        ;;
    down)
        select_copy "${1:-}" "${2:-}"
        compose down --volumes --remove-orphans
        ;;
    *)
        log_error "usage: prodlike.sh build | up <name> <slot> [dump.sql] | compose <name> <slot> <args> | down <name> <slot>"
        exit 1
        ;;
esac
