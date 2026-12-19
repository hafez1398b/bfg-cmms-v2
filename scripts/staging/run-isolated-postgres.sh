#!/usr/bin/env bash
# Run only inside the disposable staging test container. Never start the BFG application.
set -Eeuo pipefail
cd /app
if [[ "$(id -u)" == 0 ]]; then echo "Refusing to run as root" >&2; exit 1; fi
if [[ "${BFG_ISOLATED_POSTGRES_TEST:-}" != 1 ]]; then echo "Use the dedicated test image" >&2; exit 1; fi
unset DATABASE_URL PGHOST PGHOSTADDR PGPORT PGUSER PGDATABASE PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS
export USER="$(id -un)"
set -- /usr/lib/postgresql/*/bin/pg_ctl
if [[ $# != 1 || ! -x "$1" ]]; then echo "Exactly one PostgreSQL server installation required" >&2; exit 1; fi
bindir="$(dirname "$1")"
scratch="$(mktemp -d /tmp/bfg-structure-test-XXXXXXXX)"
chmod 700 "$scratch"
data="$scratch/data"
socket="$scratch/socket"
mkdir -m 700 "$socket"
cleanup() {
  result=$?
  trap - EXIT
  if [[ -f "$data/postmaster.pid" ]]; then
    "$bindir/pg_ctl" -D "$data" -m fast -w stop >/dev/null 2>&1 || result=1
  fi
  rm -rf -- "$scratch"
  exit "$result"
}
trap cleanup EXIT
export STRUCTURE_TEST_SOCKET="$socket"
export STRUCTURE_TEST_PORT=5432
echo "CANDIDATE_SHA=${BFG_TEST_SHA:-UNKNOWN}"
node --version
npm --version
"$bindir/postgres" --version
"$bindir/initdb" -D "$data" -U "$USER" --auth=trust --encoding=UTF8 --no-locale
"$bindir/pg_ctl" -D "$data" -l "$scratch/postgres.log" -o "-c listen_addresses='' -c unix_socket_directories='$socket' -c unix_socket_permissions=0700 -p $STRUCTURE_TEST_PORT" -w start
"$bindir/createdb" -h "$socket" -p "$STRUCTURE_TEST_PORT" -U "$USER" structure_test
"$bindir/psql" --no-psqlrc -h "$socket" -p "$STRUCTURE_TEST_PORT" -U "$USER" -d structure_test -v ON_ERROR_STOP=1 -f schema.sql
# The new migration must also be safe when rerun on an initialized disposable schema.
"$bindir/psql" --no-psqlrc -h "$socket" -p "$STRUCTURE_TEST_PORT" -U "$USER" -d structure_test -v ON_ERROR_STOP=1 -f migrations/021_equipment_source_documents.sql
# Run the complete test suite with the opt-in PostgreSQL test enabled.
npm test 2>&1 | tee "$scratch/npm-test.tap"
grep -Eq '^# fail 0$' "$scratch/npm-test.tap"
grep -Eq '^# skipped 0$' "$scratch/npm-test.tap"
grep -Eq '^ok [0-9]+ - structure review on PostgreSQL$' "$scratch/npm-test.tap"
grep -Eq '^# cancelled 0$' "$scratch/npm-test.tap"
# Do not label an incomplete or skipped run as a PASS.
echo "POSTGRES_INTEGRATION=PASS"
echo "FULL_TEST_SUITE=PASS"
echo "PRODUCTION_CONNECTION=NOT_CONFIGURED"
