#!/usr/bin/env bash
# Builds a clean database in a throw-away container and runs every check of test.sql. Usage: bash db/test.sh
set -euo pipefail
cd "$(dirname "$0")"
name="uz3d-db-test-$$"
docker build -q -t uz3d-pg:18 . >/dev/null
trap 'docker rm -f -v "$name" >/dev/null 2>&1 || true' EXIT
docker run -d --rm --name "$name" --tmpfs /var/lib/postgresql:rw,size=1500m -e POSTGRES_PASSWORD=postgres uz3d-pg:18 -c fsync=off -c max_locks_per_transaction=512 >/dev/null
for _ in $(seq 60); do docker exec "$name" pg_isready -q -h 127.0.0.1 -U postgres && break; sleep 1; done
sql() { docker exec -i "$name" psql -q -h 127.0.0.1 -U postgres -d "$1" -v ON_ERROR_STOP=1 "${@:2}"; }
# builds the database `uz3d` through the migrations and compares it with schema.sql + logic.sql
py=$(for p in python3 python; do "$p" -c '' >/dev/null 2>&1 && { echo "$p"; break; }; done)
"$py" test_migrate.py "$name"
out=$(sql uz3d < test.sql)
grep -vE '^PASSED|^$' <<< "$out"
! grep -q '^FAILED' <<< "$out" && grep -q 'JAMI [1-9]' <<< "$out"
