#!/usr/bin/env bash
set -Eeuo pipefail

# ==============================================================================
# Script Name: validate.sh
# Description: Validates this repository's observability bundle before it ships:
#              promtool checks of scrape.yml and the rules and rule unit tests (the image
#              the shared stack's Prometheus runs), and contract.py for what promtool cannot see.
#              Files are copied into a throwaway container with `docker cp`, not
#              bind-mounted, so it behaves the same on a laptop and on the self-hosted runner.
#
# Usage:       bash deployment/observability/validate.sh
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR

# shellcheck source=deployment/vendor/toolkit/log.sh
source "$SCRIPT_DIR/../vendor/toolkit/log.sh"

# The image whose promtool judges the rules; keep it on the Prometheus line the shared stack runs.
readonly PROMETHEUS_IMAGE='prom/prometheus:v3.17.0'

# Git Bash on Windows would turn the paths inside the container into Windows ones.
export MSYS_NO_PATHCONV=1

FAILED=()
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

# run <name> <entrypoint> <target dir> [args...]: copies the bundle's rules, tests and scrape.yml into the container.
run() {
    local name="$1" entrypoint="$2" target="$3"
    shift 3
    local id output status=0 source="$WORK_DIR"
    id="$(docker create --entrypoint "$entrypoint" "$PROMETHEUS_IMAGE" "$@")"
    # Git Bash on Windows: hand docker a native path.
    command -v cygpath >/dev/null && source="$(cygpath -m "$source")"
    docker cp "$source/." "$id:$target" >/dev/null
    output="$(docker start --attach "$id" 2>&1)" || status=$?
    docker rm --force "$id" >/dev/null
    if [[ $status -eq 0 ]]; then
        log_ok "$name"
    else
        log_error "$name"
        echo "$output"
        FAILED+=("$name")
    fi
}

# What promtool cannot see: selectors, runbook links, a firing and a silent test per alert, datasources.
contract() {
    local root="$SCRIPT_DIR/../.." python
    python="$(command -v python3 || command -v python)" || {
        log_error 'python is required for the contract check'
        FAILED+=('contract')
        return
    }
    command -v cygpath >/dev/null && root="$(cygpath -m "$root")"
    if "$python" "$root/deployment/observability/contract.py" "$root"; then
        log_ok 'bundle contract (project selectors, runbook links, tests per alert, datasource uids)'
    else
        log_error 'bundle contract'
        FAILED+=('contract')
    fi
}

main() {
    cp -R "$SCRIPT_DIR"/prometheus/* "$SCRIPT_DIR/scrape.yml" "$WORK_DIR/"
    # Loads scrape.yml the way the shared stack does.
    printf 'rule_files: [rules/*.yml]\nscrape_config_files: [scrape.yml]\n' >"$WORK_DIR/prometheus.yml"
    # mktemp makes the folder private, `docker cp` keeps that, and promtool runs as another user.
    chmod -R a+rX "$WORK_DIR"

    run 'promtool check config (scrape.yml)' promtool /bundle check config --syntax-only /bundle/prometheus.yml
    # The shared stack's installer refuses two alerts with the same name and labels.
    run 'promtool check rules' sh /bundle -c 'promtool check rules --lint=duplicate-rules --lint-fatal /bundle/rules/*.yml'
    run 'promtool test rules' sh /bundle -c 'promtool test rules /bundle/tests/*.test.yml'
    contract

    if [[ ${#FAILED[@]} -gt 0 ]]; then
        log_error "Failed: ${FAILED[*]}"
        exit 1
    fi
    log_ok 'Observability bundle is valid'
}

main
