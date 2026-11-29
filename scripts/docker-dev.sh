#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export DEV_UID="${DEV_UID:-$(id -u)}"
export DEV_GID="${DEV_GID:-$(id -g)}"
command -v docker >/dev/null || { echo 'Install Docker with Compose first.' >&2; exit 1; }
mode=${1:-up}
case "$mode" in
  down) exec docker compose down ;;
  check) exec docker compose run --build --rm tools npm run verify ;;
  shell) exec docker compose run --build --rm tools sh ;;
  up|demo) ;;
  *) echo 'Usage: ./scripts/docker-dev.sh [up|demo|check|shell|down]' >&2; exit 1 ;;
esac
if [ "$mode" = up ]; then
  command -v supabase >/dev/null || { echo 'Install Supabase CLI 2.121.0 for the shared local backend, or use demo mode.' >&2; exit 1; }
fi
docker compose build app
docker compose run --rm -T --no-deps app node scripts/docker-env.mjs --check
if [ "$mode" = up ]; then
  # Supabase owns its Docker stack. The application never receives the Docker socket.
  # CLI output can contain privileged local keys, so never forward it into shared logs.
  cli_log=$(mktemp)
  chmod 600 "$cli_log"
  trap 'rm -f "$cli_log"' EXIT
  trap 'exit 130' HUP INT TERM
  if ! supabase start >"$cli_log" 2>&1 || ! supabase db push --local --yes >"$cli_log" 2>&1; then
    echo 'Local Supabase setup failed. Check Docker and run the Supabase CLI locally for diagnostics.' >&2
    exit 1
  fi
  if ! supabase status -o json >"$cli_log" 2>/dev/null; then
    echo 'Could not read local Supabase status.' >&2
    exit 1
  fi
  docker compose run --rm -T --no-deps app node scripts/docker-env.mjs <"$cli_log"
  rm -f "$cli_log"
  trap - EXIT HUP INT TERM
else
  docker compose run --rm -T --no-deps app node scripts/docker-env.mjs --demo
fi
exec docker compose up app
