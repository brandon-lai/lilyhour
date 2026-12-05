-- The world's clock. Vercel Hobby crons run once a day, so Supabase's pg_cron asks every minute
-- whether the world is due a tick, and when it is, pg_net posts to /api/tick with the secret.
-- The URL and the secret live in Supabase Vault (set once by hand, never in a migration or in
-- the cron job's command). The check reads the world row first, so a sleeping world costs one
-- small query a minute and no HTTP request at all. The tick takes its own lease as well: this
-- check only saves requests, the lease is the lock.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- not in an exposed schema, so no API role can see or call it
create schema if not exists lilyhour_private;
revoke all on schema lilyhour_private from public, anon, authenticated;

create or replace function lilyhour_private.maybe_tick()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  due boolean;
  tick_url text;
  tick_secret text;
  request_id bigint;
begin
  -- null when there is no world yet: the first tick makes one
  select w.next_tick_at <= now() and (w.lease_until is null or w.lease_until < now())
    into due from public.world w where w.id = 1;
  if due is false then
    return null;
  end if;
  select s.decrypted_secret into tick_url from vault.decrypted_secrets s where s.name = 'lilyhour_tick_url';
  select s.decrypted_secret into tick_secret from vault.decrypted_secrets s where s.name = 'lilyhour_tick_secret';
  if tick_url is null or tick_secret is null then
    raise warning 'lilyhour: the tick url or secret is missing from vault';
    return null;
  end if;
  -- pg_net's default timeout is 5 s; a tick works for up to about 30 s
  select net.http_post(
    url := tick_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('authorization', 'Bearer ' || tick_secret, 'content-type', 'application/json'),
    timeout_milliseconds := 120000
  ) into request_id;
  return request_id;
end;
$$;

revoke all on function lilyhour_private.maybe_tick() from public, anon, authenticated;

select cron.schedule('lilyhour-tick', '* * * * *', 'select lilyhour_private.maybe_tick()');

-- pg_cron keeps a row per run forever; a week is plenty for the health page and the evidence
select cron.schedule('lilyhour-cron-history', '17 4 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
