#!/bin/sh
set -eu
: "${1:?Specify the locally built image to scan}"
dir=$(mktemp -d)
cleanup_archive() {
  if [ -f "$dir/image.tar" ]; then rm -- "$dir/image.tar"; fi
  rmdir "$dir"
}
trap cleanup_archive EXIT
trap 'exit 130' HUP INT TERM
# Read just the image archive. The scanner does not have the Docker socket or checkout.
docker image save --output "$dir/image.tar" "$1"
docker run --rm --user "$(id -u):$(id -g)" --read-only --cap-drop ALL \
  --security-opt no-new-privileges --volume /tmp \
  --mount "type=bind,src=$dir/image.tar,dst=/image.tar,readonly" \
  aquasec/trivy:0.76.0@sha256:2416d1f74045b57274df1a340eee6b510cacd73c66a6ccb8da092b117eb7d222 \
  image --disable-telemetry --skip-version-check --offline-scan --scanners vuln \
  --no-progress --cache-dir /tmp/db --severity HIGH,CRITICAL --exit-code 1 --input /image.tar
