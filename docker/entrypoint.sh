#!/bin/sh
set -eu
fingerprint() {
  { sha256sum package.json package-lock.json; node -p 'process.version + ":" + process.platform + ":" + process.arch'; } | sha256sum | cut -d ' ' -f 1
}
marker=node_modules/.planner-dependencies
if [ "${1:-}" = --record-dependencies ]; then
  fingerprint > "$marker"
  exit 0
fi
expected=$(fingerprint)
actual=$(cat "$marker" 2>/dev/null || true)
if [ "$actual" != "$expected" ]; then
  echo 'Synchronizing container dependencies with the lockfile…'
  npm ci
  printf '%s\n' "$expected" > "$marker"
fi
exec "$@"
