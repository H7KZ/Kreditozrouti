#!/bin/sh
# Starts nginx through the image's own entrypoint and lets a container that is told to stop leave the router first: a
# request for a container that is already gone would hang until Traefik gives up connecting to it.
STOPPING="${STOPPING_FILE:-/tmp/stopping}"
# Longer than two intervals of the health check in the Compose file, shorter than its stop_grace_period.
DRAIN_SECONDS="${DRAIN_SECONDS:-6}"

# A restarted container keeps its files.
rm -f "$STOPPING"
"${ENTRYPOINT:-/docker-entrypoint.sh}" "$@" &
server=$!

trap 'touch "$STOPPING"; sleep "$DRAIN_SECONDS"; kill -QUIT "$server" 2>/dev/null' TERM QUIT INT

# The first wait ends with the signal, the second with nginx, which finishes the requests it has.
wait "$server"
status=$?
if [ -f "$STOPPING" ]; then
    wait "$server"
    status=$?
fi
exit "$status"
