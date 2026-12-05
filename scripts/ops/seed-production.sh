#!/usr/bin/env bash
# Copies the labelled rehearsal from a local database into the empty production database, once,
# before the world goes live. Every table but `ticks` goes across (rehearsal ticks would count as
# production's "ticks today"). The world row is handed over unleased and due now, with no
# live_since: the first tick on the real clock sets it, and the site labels everything before it
# as rehearsal.
#
#   scripts/ops/seed-production.sh lilyhour_seed
#
# The database password comes from the macOS keychain and is never printed. It refuses to run if
# production already has a world.
set -euo pipefail
SRC_DB="${1:?local source database}"
REF=xazhfiijpukiajptenwg
REMOTE="host=aws-0-eu-west-3.pooler.supabase.com port=5432 dbname=postgres user=postgres.$REF sslmode=require"
PGPASSWORD="$(security find-generic-password -s lilyhour-supabase-db -a postgres -w)"
export PGPASSWORD
remote() { psql "$REMOTE" -X -A -t -q -v ON_ERROR_STOP=1 -v VERBOSITY=terse -P pager=off "$@"; }
local_db() { PGPASSWORD= psql "postgres://localhost:5432/$SRC_DB" -X -A -t -P pager=off "$@"; }

existing="$(remote -c 'select count(*) from public.world')"
if [ "$existing" != "0" ]; then
  echo "production already has a world row; refusing to seed" >&2
  exit 1
fi

DUMP="$(mktemp -t lh-seed)"
trap 'rm -f "$DUMP"' EXIT
tables=(world days memories beliefs canvases canvas_strokes sittings journal_checks weather interventions)
args=()
for t in "${tables[@]}"; do args+=(--table "public.$t"); done
PGPASSWORD= pg_dump --data-only --no-owner --no-privileges "${args[@]}" "postgres://localhost:5432/$SRC_DB" > "$DUMP"
echo "dump: $(wc -c < "$DUMP" | tr -d ' ') bytes, $(grep -c '^COPY ' "$DUMP") tables, $(grep -c 'setval' "$DUMP") sequences"

remote --single-transaction -f "$DUMP"
remote -c "update public.world set lease_until = null, lease_id = null, next_tick_at = now(), live_since = null, updated_at = now() where id = 1"

for t in "${tables[@]}"; do
  printf '%-16s local %-6s production %s\n' "$t" "$(local_db -c "select count(*) from public.$t")" "$(remote -c "select count(*) from public.$t")"
done
remote -c "select 'world sim_at ' || sim_at || ', next tick ' || next_tick_at || ', live_since ' || coalesce(live_since::text, 'null') from public.world"
