#!/usr/bin/env bash
set -Eeuo pipefail

# ==============================================================================
# Script Name: validate.sh
# Description: Validates this repository's observability bundle before it ships:
#              promtool rule check and rule unit tests (the image the shared stack's
#              Prometheus runs), YAML/JSON parse of the Loki rules and dashboards, and
#              the contract checks (every rule selects project="kreditozrouti"; every
#              dashboard datasource uid is `prometheus`, `loki-kreditozrouti` or `umami`).
#              Files are copied into a throwaway container with `docker cp`, not
#              bind-mounted, so it behaves the same on a laptop and on the self-hosted runner.
#
# Usage:       bash deployment/observability/validate.sh
#              (Git Bash on Windows: MSYS_NO_PATHCONV=1 bash deployment/observability/validate.sh)
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR

# shellcheck source=deployment/vendor/toolkit/log.sh
source "$SCRIPT_DIR/../vendor/toolkit/log.sh"

# The image whose promtool judges the rules; keep it on the Prometheus line the shared stack runs.
readonly PROMETHEUS_IMAGE='prom/prometheus:v3.17.0'

FAILED=()

# run <name> <entrypoint> <target dir> [args...]: copies the bundle's prometheus/ directory into the container.
run() {
    local name="$1" entrypoint="$2" target="$3"
    shift 3
    local id output status=0 source="$SCRIPT_DIR/prometheus"
    id="$(docker create --entrypoint "$entrypoint" "$PROMETHEUS_IMAGE" "$@")"
    # Git Bash on Windows: hand docker a native path (run with MSYS_NO_PATHCONV=1 there).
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

# Parses every file and enforces the bundle contract (docs/architecture/MONITORING.md).
contract() {
    local dir="$SCRIPT_DIR" python
    python="$(command -v python3 || command -v python)" || {
        log_error 'python is required for the contract check'
        FAILED+=('contract')
        return
    }
    if "$python" - "$dir" <<'PY'
import glob, json, re, sys
import yaml

root = sys.argv[1]
problems = []

for path in sorted(glob.glob(f"{root}/prometheus/rules/*.yml") + glob.glob(f"{root}/loki/rules/*.yml")):
    for group in yaml.safe_load(open(path, encoding="utf-8"))["groups"]:
        for rule in group["rules"]:
            name = rule.get("alert") or rule.get("record")
            if 'project="kreditozrouti"' not in rule["expr"] and rule.get("alert") != "Watchdog":
                problems.append(f'{path}: {name} does not select project="kreditozrouti"')

allowed = {"prometheus", "loki-kreditozrouti", "umami", "-- Grafana --"}

def datasources(node):
    if isinstance(node, dict):
        ds = node.get("datasource")
        if isinstance(ds, dict) and "uid" in ds:
            yield ds["uid"]
        for value in node.values():
            yield from datasources(value)
    elif isinstance(node, list):
        for value in node:
            yield from datasources(value)

for path in sorted(glob.glob(f"{root}/grafana/dashboards/*.json")):
    dashboard = json.load(open(path, encoding="utf-8"))
    for uid in set(datasources(dashboard)):
        if uid not in allowed and not re.fullmatch(r"\$\{?\w+\}?", uid):
            problems.append(f"{path}: datasource uid {uid!r} is not one the shared stack provisions")

if problems:
    print("\n".join(problems))
    sys.exit(1)
PY
    then
        log_ok 'bundle contract (project selectors, datasource uids, rule and dashboard syntax)'
    else
        log_error 'bundle contract'
        FAILED+=('contract')
    fi
}

main() {
    run 'promtool check rules' sh /bundle -c 'promtool check rules /bundle/rules/*.yml'
    run 'promtool test rules' promtool /bundle test rules /bundle/tests/alerts.test.yml
    contract

    if [[ ${#FAILED[@]} -gt 0 ]]; then
        log_error "Failed: ${FAILED[*]}"
        exit 1
    fi
    log_ok 'Observability bundle is valid'
}

main
