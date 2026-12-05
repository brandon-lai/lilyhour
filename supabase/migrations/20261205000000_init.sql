-- Lilyhour: one painter, one garden, one world row. Everything is written by the tick (the
-- server's own database role) and read by the site's server code; no table is exposed to the
-- anon or authenticated roles: RLS is on everywhere, the one policy on each table denies them
-- every row, and their grants are revoked as well.

create table public.world (
  id smallint primary key default 1 check (id = 1),
  -- how far the world has been run
  sim_at timestamptz not null,
  state jsonb not null,
  lease_until timestamptz,
  lease_id uuid,
  next_tick_at timestamptz not null default now(),
  -- when he began living on the real clock (days before are the labelled rehearsal)
  live_since timestamptz,
  -- the world code that last ticked, and since when
  code_hash text,
  code_since timestamptz,
  core_hash text not null,
  updated_at timestamptz not null default now()
);

create table public.ticks (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  sim_from timestamptz,
  sim_to timestamptz,
  steps integer not null default 0,
  ok boolean not null default false,
  busy boolean not null default false,
  error text,
  mind text,
  credits numeric(10, 4) not null default 0,
  wall_ms integer,
  -- CPU the tick used: Vercel Hobby's Active CPU allowance is shared by the whole team
  cpu_ms integer,
  paint_ms integer,
  weather_source text,
  status text,
  code_hash text
);
create index ticks_started_at on public.ticks (started_at desc);

create table public.days (
  day date primary key,
  world_date text not null,
  kind text not null default 'live' check (kind in ('live', 'rehearsal')),
  woke_at timestamptz,
  plan jsonb,
  plan_mind text,
  reflection text,
  reflection_mind text,
  journal text,
  journal_mind text,
  weather jsonb,
  summary jsonb,
  needs_end jsonb,
  credits numeric(10, 4) not null default 0
);

create table public.memories (
  id bigint generated always as identity primary key,
  at timestamptz not null,
  day date not null,
  kind text not null,
  text text not null,
  importance smallint not null check (importance between 1 and 10),
  valence real not null default 0,
  mind text not null,
  canvas_id bigint,
  consolidated boolean not null default false,
  tsv tsvector generated always as (to_tsvector('english', text)) stored
);
create index memories_tsv on public.memories using gin (tsv);
create index memories_at on public.memories (at desc);
create index memories_day on public.memories (day);

create table public.beliefs (
  id bigint generated always as identity primary key,
  key text not null unique,
  kind text not null check (kind in ('belief', 'habit')),
  text text not null,
  strength real not null,
  evidence jsonb not null default '[]',
  formed_on date not null,
  updated_on date not null,
  retired_on date,
  mind text not null
);

create table public.canvases (
  id bigint generated always as identity primary key,
  title text not null,
  motif text not null,
  series_key text not null,
  series text not null,
  light jsonb not null,
  kind text not null default 'live' check (kind in ('live', 'rehearsal')),
  status text not null default 'in_progress' check (status in ('in_progress', 'finished', 'abandoned', 'destroyed')),
  begun_at timestamptz not null,
  begun_day date not null,
  ended_at timestamptz,
  ended_day date,
  -- his intent in words and the engine settings it came to, with which mind made it
  intent jsonb not null,
  engine_intent jsonb not null,
  -- the planner's saved place, so a later tick carries the painting on
  plan jsonb not null,
  sittings integer not null default 0,
  minutes integer not null default 0,
  strokes integer not null default 0,
  coverage real not null default 0,
  error real,
  signed boolean,
  thought text,
  thought_mind text,
  weather jsonb not null default '[]',
  -- the whole stroke log (gzip) once the canvas has ended; chunks live in canvas_strokes until then
  log bytea,
  log_sha text,
  final_sha text,
  half_sha text,
  image bytea,
  thumb bytea,
  width integer,
  height integer,
  faulted boolean not null default false,
  note text
);
create index canvases_status on public.canvases (status, ended_at desc);
create index canvases_series on public.canvases (series_key, begun_at);

-- Strokes of a canvas still on the easel: appended a chunk per step, never rewritten.
create table public.canvas_strokes (
  canvas_id bigint not null references public.canvases (id) on delete cascade,
  seq integer not null,
  bytes bytea not null,
  primary key (canvas_id, seq)
);

create table public.sittings (
  id bigint generated always as identity primary key,
  canvas_id bigint not null references public.canvases (id) on delete cascade,
  day date not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  minutes integer not null default 0,
  strokes integer not null default 0,
  light jsonb not null,
  weather text,
  error_start real,
  error_end real,
  coverage_end real,
  verdict text,
  words text,
  mind text,
  step_backs jsonb not null default '[]'
);
create index sittings_canvas on public.sittings (canvas_id, started_at);
create index sittings_day on public.sittings (day);

create table public.journal_checks (
  id bigint generated always as identity primary key,
  day date not null,
  at timestamptz not null default now(),
  ok boolean not null,
  flags jsonb not null
);

create table public.weather (
  hour timestamptz primary key,
  data jsonb not null,
  source text not null,
  fetched_at timestamptz not null default now()
);

-- Any human fix to the running world is written here; "days with no fix" counts from the last.
create table public.interventions (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  what text not null
);

do $$
declare t text;
begin
  foreach t in array array['world', 'ticks', 'days', 'memories', 'beliefs', 'canvases', 'canvas_strokes', 'sittings', 'journal_checks', 'weather', 'interventions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    -- said outright as well, so the intent is in the schema and not only in an absence
    execute format('create policy %I on public.%I for all to anon, authenticated using (false) with check (false)', 'no api access', t);
  end loop;
end $$;

revoke all on all sequences in schema public from anon, authenticated;
