#!/bin/sh
# Shared by the host and Docker development launchers. Run from the repository root.
set -eu
project=headcount-planner
network=headcount-planner-local
fail() { printf '%s\n' "$1" >&2; exit 1; }

command -v supabase >/dev/null || fail 'Install the Supabase CLI to start the local backend.'
command -v docker >/dev/null || fail 'Start Docker to run local Supabase.'
grep -qx "project_id = \"$project\"" supabase/config.toml || fail 'Unexpected Supabase project. Check supabase/config.toml.'

if ! docker network inspect "$network" >/dev/null 2>&1; then
  docker network create --driver bridge --label "io.forma.purpose=$network" \
    --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 "$network" >/dev/null
fi
policy=$(docker network inspect --format '{{.Driver}} {{index .Options "com.docker.network.bridge.host_binding_ipv4"}} {{index .Labels "io.forma.purpose"}}' "$network")
[ "$policy" = "bridge 127.0.0.1 $network" ] || fail "Conflicting Docker network $network. Check its owner and localhost binding before continuing."

containers() {
  docker ps -q --filter "label=com.supabase.cli.project=$project"
}
local_ports() {
  [ -n "$1" ] || return 1
  # docker ps -q supplies one container ID per line. Check every published address,
  # including extra IPv6 bindings and the development inbox and admin console.
  # shellcheck disable=SC2086
  bindings=$(docker inspect --type container --format '{{range .NetworkSettings.Ports}}{{range .}}{{println .HostIp .HostPort}}{{end}}{{end}}' $1) || return 1
  sorted=$(printf '%s\n' "$bindings" | sed '/^$/d' | LC_ALL=C sort)
  [ "$sorted" = "$(printf '127.0.0.1 %s\n' 55421 55422 55423 55424)" ]
}

existing=$(containers)
if [ -n "$existing" ] && ! local_ports "$existing"; then
  fail "Existing Supabase port bindings need a restart. Run supabase stop --project-id $project and retry. Keep the data volumes."
fi
# Suppress both streams because the CLI can print private local credentials.
supabase start --network-id "$network" >/dev/null 2>&1 || fail 'Local Supabase startup failed. Check Docker, CLI version and available ports.'
running=$(containers)
if ! local_ports "$running"; then
  if [ -z "$existing" ]; then
    supabase stop --project-id "$project" >/dev/null 2>&1 || fail "Could not stop the new Supabase services. Check Docker for project $project."
  fi
  fail 'Local Supabase must publish only ports 55421–55424 on 127.0.0.1. Check the Docker network.'
fi
echo 'Verified local Supabase addresses. Applying pending migrations without resetting data.'
supabase db push --local --yes >/dev/null 2>&1 || fail 'Local Supabase migration failed. Review the pending migrations and database health.'
