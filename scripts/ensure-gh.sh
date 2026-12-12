#!/usr/bin/env bash
# Puts the GitHub CLI on PATH for the rest of a GitHub Actions job. The self-hosted runner has no gh and no sudo, so
# jobs that call gh fail there with "command not found". Uses the runner's own gh when present; otherwise downloads one
# pinned release, checks its SHA-256 and adds it through GITHUB_PATH.
# Usage: bash scripts/ensure-gh.sh (inside a GitHub Actions job)
set -Eeuo pipefail

SCRIPT_NAME=ensure-gh
VERSION=2.107.0
SHA256=3ff57ee1d323cf8ccb836f8fa4e59b9490aec0ebf596478e90f2ddd796bbb270

log() { echo "[$SCRIPT_NAME] $*"; }
log_success() { echo "[$SCRIPT_NAME] OK: $*"; }
log_warning() { echo "[$SCRIPT_NAME] WARNING: $*" >&2; }
log_error() { echo "[$SCRIPT_NAME] ERROR: $*" >&2; }

if command -v gh >/dev/null 2>&1; then
    log_success "using the runner's $(gh --version | head -1)"
    exit 0
fi

dir="${RUNNER_TEMP:?RUNNER_TEMP is required}/gh-$VERSION"
archive="$dir/gh.tar.gz"
mkdir -p "$dir"
log "gh not found; downloading v$VERSION"
curl -fsSL --retry 3 -o "$archive" "https://github.com/cli/cli/releases/download/v$VERSION/gh_${VERSION}_linux_amd64.tar.gz"
if ! echo "$SHA256  $archive" | sha256sum -c --quiet -; then
    log_error "checksum mismatch for gh v$VERSION"
    exit 1
fi
tar -xzf "$archive" -C "$dir" --strip-components=2 "gh_${VERSION}_linux_amd64/bin/gh"
echo "$dir" >>"${GITHUB_PATH:?GITHUB_PATH is required}"
log_success "$("$dir/gh" --version | head -1)"
