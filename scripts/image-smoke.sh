#!/usr/bin/env bash
# Prove the production image is deployable before Coolify builds it:
#   1. build the image
#   2. boot the web app against a FRESH throwaway database; it migrates at start
#      (prisma migrate deploy), so a schema that only works on an old database fails here
#   3. require /api/health to answer, from outside and from inside the container
#   4. boot the worker from the same image (`pnpm workers`) and require it to keep running
# Needs `task up` (Postgres + Redis) first.
#
# NOTE: this builds from your WORKING TREE, so uncommitted files are included. Coolify
# builds from git, so commit everything the app needs (migrations included) before you
# trust a green run here.
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=merchops-app:local
DB=merchops_smoke
HOST=host.docker.internal # containers reach compose infra through the host's published ports
WEB=merchops-web-smoke
WORKER=merchops-worker-smoke
COMPOSE=(docker compose -f compose.infra.yaml)

info() { printf '\033[36m▸ %s\033[0m\n' "$1"; }
ok()   { printf '\033[32m✓ %s\033[0m\n' "$1"; }
die()  {
  printf '\033[31m✗ %s\033[0m\n' "$1" >&2
  for c in "$WEB" "$WORKER"; do docker logs "$c" 2>&1 | tail -15 || true; done
  exit 1
}
psql_in() { "${COMPOSE[@]}" exec -T postgres psql -U merchops -v ON_ERROR_STOP=1 "$@"; }
cleanup() {
  docker rm -f "$WEB" "$WORKER" >/dev/null 2>&1 || true
  psql_in -d postgres -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" >/dev/null 2>&1 || true
}
trap cleanup EXIT

"${COMPOSE[@]}" ps --status running postgres | grep -q postgres || die "local infra is down — run: task up"

info "Building $IMAGE"
docker build -q --target runner -t "$IMAGE" . >/dev/null
ok "Image built"

info "Creating a fresh database ($DB)"
psql_in -d postgres -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" >/dev/null
psql_in -d postgres -c "CREATE DATABASE $DB" >/dev/null

# Throwaway credentials, generated per run so no secret-shaped literal lives in the repo.
AUTH_SECRET=$(openssl rand -base64 32)
ENC_KEY=$(openssl rand -hex 32)
DB_URL="postgresql://merchops:merchops@$HOST:5848/$DB"
REDIS_URL="redis://$HOST:6848"
ENV_ARGS=(
  -e NODE_ENV=production
  -e "DATABASE_URL=$DB_URL"
  -e "REDIS_URL=$REDIS_URL"
  -e NEXTAUTH_URL=http://localhost:3000
  -e "NEXTAUTH_SECRET=$AUTH_SECRET"
  -e AUTH_TRUST_HOST=true
  -e "ENCRYPTION_KEY=$ENC_KEY"
)

info "Booting the web app"
docker run -d --name "$WEB" -p 4016:3000 "${ENV_ARGS[@]}" "$IMAGE" >/dev/null
UP=0
for _ in $(seq 1 90); do
  if curl -fsS http://localhost:4016/api/health >/dev/null 2>&1; then UP=1; break; fi
  sleep 1
done
[ "$UP" = 1 ] || die "/api/health did not answer within 90s"
ok "/api/health answered (the web image migrated an empty database on start)"
N=$(psql_in -d "$DB" -At -c "select count(*) from _prisma_migrations where finished_at is not null")
[ "$N" -gt 0 ] || die "no migrations recorded after web start"
ok "$N migrations applied"
docker exec "$WEB" curl -fsS http://localhost:3000/api/health >/dev/null || die "in-container localhost health probe failed"
ok "in-container localhost probe passed"

info "Booting the worker from the same image"
docker run -d --name "$WORKER" "${ENV_ARGS[@]}" "$IMAGE" pnpm workers >/dev/null
sleep 10
[ "$(docker inspect -f '{{.State.Running}}' "$WORKER")" = true ] \
  || die "worker exited during startup"
ok "worker is running — image is deployable"
