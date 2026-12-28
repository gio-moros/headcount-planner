#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export EXPO_PUBLIC_SUPABASE_URL=https://planner.example.invalid
export EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_ci_fixture
private_dir=$(mktemp -d)
export TLS_FIXTURE="$private_dir/tls"
mkdir -m 755 "$TLS_FIXTURE"
project="forma-smoke-$$"
export PLANNER_IMAGE="$project-web:local"
release_compose() {
  docker compose --env-file /dev/null -p "$project" -f compose.release.yaml -f docker/compose.smoke.yaml "$@"
}
cleanup_release() {
  release_compose down --remove-orphans || true
  for file in "$TLS_FIXTURE/fixture.key" "$TLS_FIXTURE/fixture.crt" "$TLS_FIXTURE/listener.conf" "$private_dir/openssl.log"; do
    if [ -f "$file" ]; then rm -- "$file"; fi
  done
  rmdir "$TLS_FIXTURE" "$private_dir"
}
trap cleanup_release EXIT
trap 'exit 130' HUP INT TERM
openssl req -x509 -newkey rsa:2048 -noenc -days 1 -subj '/CN=release.test' \
  -addext 'subjectAltName=DNS:release.test' -keyout "$TLS_FIXTURE/fixture.key" \
  -out "$TLS_FIXTURE/fixture.crt" 2>"$private_dir/openssl.log" || {
    echo 'Could not create the temporary TLS certificate. Use OpenSSL 3 or later.' >&2
    exit 1
  }
cat >"$TLS_FIXTURE/listener.conf" <<'EOF'
listen 8443 ssl;
ssl_certificate /etc/nginx/https/fixture.crt;
ssl_certificate_key /etc/nginx/https/fixture.key;
EOF
# The key is for this test only. Keep the enclosing directory private on the runner.
chmod 644 "$TLS_FIXTURE/fixture.key" "$TLS_FIXTURE/fixture.crt" "$TLS_FIXTURE/listener.conf"
release_compose build web check
sh scripts/check-image.sh "$PLANNER_IMAGE"
release_compose up -d --wait --wait-timeout 60 web
release_compose exec -T web sh -ec 'test "$(id -u)" != 0 && test ! -w /srv/planner && test ! -e /srv/planner/.env && ! command -v node'
mkdir -p test-results
release_compose run --no-deps --rm -T check >test-results/release-container.json
cat test-results/release-container.json
