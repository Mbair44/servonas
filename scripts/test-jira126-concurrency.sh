#!/usr/bin/env bash
set -euo pipefail
PG_BIN="${PG_BIN:-/opt/homebrew/bin}"
ROOT="$(mktemp -d /tmp/jira126-pg.XXXXXX)"
trap '"$PG_BIN/pg_ctl" -D "$ROOT/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$ROOT"' EXIT
"$PG_BIN/initdb" -D "$ROOT/data" --no-locale --encoding=UTF8 -A trust >/dev/null
"$PG_BIN/pg_ctl" -D "$ROOT/data" -o "-k $ROOT -c shared_buffers=16MB -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap -c fsync=off" -w start >/dev/null
"$PG_BIN/psql" -h "$ROOT" -d postgres -v ON_ERROR_STOP=1 -f scripts/jira126-concurrency-fixture.sql
echo "Jira #126 isolated PostgreSQL fixture: PASS"
