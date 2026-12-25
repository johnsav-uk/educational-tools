#!/bin/sh
# Runs supabase-alevel.sql twice against a scratch Postgres database (with a
# stand-in for Supabase's auth schema and a copy of the 100 Days tables), then
# the access tests. Needs psql and a running Postgres you can create databases on.
# Usage: PGHOST=... PGPORT=... PGUSER=... sh alevel-chem/tests/sql/run.sh
set -e
dir=$(cd "$(dirname "$0")" && pwd)
psql -q -c "drop database if exists al_test" -c "create database al_test"
psql -q -d al_test -v ON_ERROR_STOP=1 -f "$dir/stub.sql" -f "$dir/../../supabase-alevel.sql" -f "$dir/../../supabase-alevel.sql" 2>&1 | grep -v NOTICE || true
psql -q -d al_test -f "$dir/test.sql"
