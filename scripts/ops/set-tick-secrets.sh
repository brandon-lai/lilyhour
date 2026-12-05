#!/usr/bin/env bash
# Puts the tick's URL and bearer secret into Supabase Vault, where pg_cron's job reads them; the
# cron job's own SQL holds neither. Creates them, or updates them in place when they exist (to
# rotate the secret, change it in Vercel first, then run this).
#
#   scripts/ops/set-tick-secrets.sh https://lilyhour.vercel.app/api/tick
#
# The secret comes from the macOS keychain (the same value as Vercel's LILYHOUR_TICK_SECRET) and
# goes to psql through its environment, so it never appears in a command line or in output.
set -euo pipefail
URL="${1:?tick url}"
REF=xazhfiijpukiajptenwg
REMOTE="host=aws-0-eu-west-3.pooler.supabase.com port=5432 dbname=postgres user=postgres.$REF sslmode=require"
PGPASSWORD="$(security find-generic-password -s lilyhour-supabase-db -a postgres -w)"
LH_TICK_SECRET="$(security find-generic-password -s lilyhour-tick-secret -a lilyhour -w)"
LH_TICK_URL="$URL"
export PGPASSWORD LH_TICK_SECRET LH_TICK_URL
psql "$REMOTE" -X -A -t -q -v ON_ERROR_STOP=1 -v VERBOSITY=terse -P pager=off <<'SQL'
\getenv tick_url LH_TICK_URL
\getenv tick_secret LH_TICK_SECRET
select case when exists (select 1 from vault.secrets where name = 'lilyhour_tick_url')
  then vault.update_secret((select id from vault.secrets where name = 'lilyhour_tick_url'), :'tick_url')::text
  else vault.create_secret(:'tick_url', 'lilyhour_tick_url')::text end \g /dev/null
select case when exists (select 1 from vault.secrets where name = 'lilyhour_tick_secret')
  then vault.update_secret((select id from vault.secrets where name = 'lilyhour_tick_secret'), :'tick_secret')::text
  else vault.create_secret(:'tick_secret', 'lilyhour_tick_secret')::text end \g /dev/null
select 'vault: ' || string_agg(name || ' (' || length(decrypted_secret) || ' chars)', ', ' order by name)
from vault.decrypted_secrets where name like 'lilyhour_tick_%';
SQL
