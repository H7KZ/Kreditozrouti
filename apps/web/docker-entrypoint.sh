#!/bin/sh
# Writes the settings of this container into the page, before nginx starts. Only the page may hold them: browsers keep the
# files in /assets for a year under a name made from their content, so those must be the same in every container.
set -e

PAGE="${DIST_DIR:-/usr/share/nginx/html}/index.html"

# The value of an HTML attribute, and then the right side of a sed expression with | as the separator.
escape() {
    printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/"/\&quot;/g' -e 's/</\&lt;/g' -e 's/[\\&|]/\\&/g'
}

fill() {
    sed -i "s|__$1_PLACEHOLDER__|$(escape "$2")|g" "$PAGE"
}

fill VITE_FARO_COLLECTOR_URL "$VITE_FARO_COLLECTOR_URL"
fill VITE_APP_VERSION "${VITE_APP_VERSION:-latest}"
fill VITE_APP_ENV "${VITE_APP_ENV:-production}"
fill VITE_UMAMI_WEBSITE_ID "$VITE_UMAMI_WEBSITE_ID"

echo "Settings are in the page."
