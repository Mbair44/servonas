#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
suffix=$$
network="jira127-test-$suffix"
db="jira127-db-$suffix"
api="jira127-api-$suffix"
cleanup() {
  result=$?
  if [ "$result" -ne 0 ]; then docker logs "$api" >&2 2>/dev/null || true; docker logs "$db" >&2 2>/dev/null | tail -12 || true; fi
  docker rm -f "$api" "$db" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT
# Only locally cached images are permitted. The API binds to loopback.
docker network create "$network" >/dev/null
docker run --pull=never -d --name "$db" --network "$network" --network-alias db \
  -e POSTGRES_PASSWORD=local-synthetic-only postgres:17-alpine >/dev/null
for attempt in $(seq 1 60); do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
for file in tests/fixtures/jira127-phase2/schema.sql \
  supabase/migrations/20261226000100_jira127_authorization_candidate.sql \
  tests/fixtures/jira127-phase2/http-seed.sql; do
  docker exec -i "$db" psql -U postgres -d postgres -v ON_ERROR_STOP=1 < "$root/$file" >/dev/null
done
docker run --pull=never -d --name "$api" --network "$network" -p 127.0.0.1::3000 \
  -e PGRST_DB_URI=postgres://jira127_authenticator:local-synthetic-only@db:5432/postgres \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon \
  -e PGRST_JWT_SECRET=jira127-local-synthetic-jwt-secret-00000000 \
  public.ecr.aws/supabase/postgrest:v16.8 >/dev/null
port=$(docker port "$api" 3000/tcp | awk -F: 'NR==1 {print $NF}')
python3 "$root/scripts/test-jira127-postgrest.py" "$port" || { docker logs "$api" >&2; exit 1; }
