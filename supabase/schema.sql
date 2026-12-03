-- =====================================================================
-- Research Wing Work Tracker — Supabase / PostgreSQL schema
-- No storage buckets: only text, timestamps and URLs are stored.
-- Run in the Supabase SQL editor (in order).
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------- Enums ----------
create type member_role as enum ('RA', 'RE', 'RP', 'EXEC');

create type session_status as enum (
  'active',            -- timer running
  'auto_paused',       -- hit 2h limit, report not yet submitted
  'draft',             -- manually paused, report not yet submitted
  'pending_approval',  -- report submitted, waiting for exec
  'approved',
  'revision_required'
);

-- ---------- users (profile table, 1:1 with auth.users) ----------
create table public.users (
  id                    uuid primary key references auth.users(id) on delete cascade,
  email                 text not null unique,
  full_name             text not null,
  role                  member_role not null default 'RA',
  weekly_target_minutes integer not null default 600 check (weekly_target_minutes >= 0), -- RA 10h default
  github_username       text,
  is_active             boolean not null default true,
  created_at            timestamptz not null default now()
);

-- Default targets by role (used by trigger below; execs can change per user)
create or replace function public.default_target_minutes(r member_role)
returns integer language sql immutable as $$
  select case r when 'RA' then 600 when 'RE' then 720 when 'RP' then 480 when 'EXEC' then 480 end;
$$;

-- Auto-create profile on signup. Everyone starts as RA; an exec promotes them.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.users (id, email, full_name, role, weekly_target_minutes)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    'RA',
    public.default_target_minutes('RA')
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- work_sessions ----------
create table public.work_sessions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.users(id) on delete cascade,
  task_title        text not null check (char_length(task_title) between 3 and 200),
  start_time        timestamptz not null default now(),
  expected_end_time timestamptz not null,
  end_time          timestamptz,
  duration_minutes  integer check (duration_minutes between 0 and 120),
  status            session_status not null default 'active',
  review_comment    text,
  reviewed_by       uuid references public.users(id),
  reviewed_at       timestamptz,
  adjusted_by_exec  boolean not null default false,
  created_at        timestamptz not null default now()
);

create index work_sessions_user_idx   on public.work_sessions(user_id, start_time desc);
create index work_sessions_status_idx on public.work_sessions(status);

-- Only ONE running session per user, enforced by the database.
create unique index one_active_session_per_user
  on public.work_sessions(user_id) where status = 'active';

-- ---------- session_reports ----------
create table public.session_reports (
  id                uuid primary key default gen_random_uuid(),
  session_id        uuid not null unique references public.work_sessions(id) on delete cascade,
  work_summary      text not null check (char_length(work_summary) between 20 and 10000),
  github_url        text not null check (github_url ~* '^https://(www\.)?github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(/.*)?$'),
  external_links    jsonb not null default '[]'::jsonb,
  revision_count    integer not null default 0,
  submitted_at      timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint external_links_is_array check (jsonb_typeof(external_links) = 'array'),
  constraint external_links_max check (jsonb_array_length(external_links) <= 10)
);

-- ---------- Helper: is current user an exec? (security definer avoids RLS recursion) ----------
create or replace function public.is_exec()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where id = auth.uid() and role = 'EXEC' and is_active);
$$;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.users            enable row level security;
alter table public.work_sessions    enable row level security;
alter table public.session_reports  enable row level security;

-- users: everyone signed-in can see the roster (needed for leaderboard names);
-- members may edit only harmless profile fields; execs may edit role/targets.
create policy "users_select_all" on public.users
  for select to authenticated using (true);

create policy "users_update_self" on public.users
  for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    -- members cannot change their own role / target / active flag
    and role = (select u.role from public.users u where u.id = auth.uid())
    and weekly_target_minutes = (select u.weekly_target_minutes from public.users u where u.id = auth.uid())
    and is_active = (select u.is_active from public.users u where u.id = auth.uid())
  );

create policy "users_update_exec" on public.users
  for update to authenticated
  using (public.is_exec()) with check (public.is_exec());

-- work_sessions: members read their own; execs read all.
-- ALL writes go through the SECURITY DEFINER functions below, so no direct
-- insert/update/delete policies are granted to clients.
create policy "sessions_select_own_or_exec" on public.work_sessions
  for select to authenticated using (user_id = auth.uid() or public.is_exec());

-- session_reports: same visibility; writes only via functions.
create policy "reports_select_own_or_exec" on public.session_reports
  for select to authenticated using (
    public.is_exec()
    or exists (select 1 from public.work_sessions s where s.id = session_id and s.user_id = auth.uid())
  );

revoke insert, update, delete on public.work_sessions   from authenticated, anon;
revoke insert, update, delete on public.session_reports from authenticated, anon;

-- =====================================================================
-- Server-side business logic (RPCs). Clients call supabase.rpc(...).
-- Time is always computed from server clock (now()), never from the client.
-- =====================================================================

-- Start a session. Fails if a pending report exists or a session is running.
create or replace function public.start_session(p_task_title text)
returns public.work_sessions
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row public.work_sessions;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if char_length(trim(p_task_title)) < 3 then raise exception 'Task title must be at least 3 characters'; end if;

  if exists (
    select 1 from public.work_sessions
    where user_id = v_uid and status in ('active', 'auto_paused', 'draft')
  ) then
    raise exception 'REPORT_REQUIRED: submit your pending report before starting a new session';
  end if;

  insert into public.work_sessions (user_id, task_title, start_time, expected_end_time)
  values (v_uid, trim(p_task_title), now(), now() + interval '2 hours')
  returning * into v_row;

  return v_row;
end $$;

-- Pause a session. Works for manual pause and for client-detected 2h expiry.
-- Duration is capped at 120 minutes, computed on the server.
create or replace function public.pause_session(p_session_id uuid)
returns public.work_sessions
language plpgsql security definer set search_path = public as $$
declare
  v_row public.work_sessions;
  v_end timestamptz;
  v_minutes integer;
  v_new_status session_status;
begin
  select * into v_row from public.work_sessions
  where id = p_session_id and user_id = auth.uid() for update;

  if not found then raise exception 'Session not found'; end if;
  if v_row.status <> 'active' then return v_row; end if;  -- idempotent

  v_end := least(now(), v_row.expected_end_time);
  v_minutes := least(120, greatest(0, floor(extract(epoch from (v_end - v_row.start_time)) / 60)::int));
  v_new_status := case when now() >= v_row.expected_end_time then 'auto_paused' else 'draft' end;

  update public.work_sessions
     set end_time = v_end, duration_minutes = v_minutes, status = v_new_status
   where id = p_session_id
   returning * into v_row;

  return v_row;
end $$;

-- Submit (or resubmit) the PoW report. Allowed from auto_paused / draft / revision_required.
create or replace function public.submit_report(
  p_session_id     uuid,
  p_work_summary   text,
  p_github_url     text,
  p_external_links jsonb default '[]'::jsonb
) returns public.session_reports
language plpgsql security definer set search_path = public as $$
declare
  v_session public.work_sessions;
  v_report  public.session_reports;
begin
  select * into v_session from public.work_sessions
  where id = p_session_id and user_id = auth.uid() for update;

  if not found then raise exception 'Session not found'; end if;
  if v_session.status not in ('auto_paused', 'draft', 'revision_required') then
    raise exception 'Session is not awaiting a report (status: %)', v_session.status;
  end if;

  insert into public.session_reports (session_id, work_summary, github_url, external_links)
  values (p_session_id, p_work_summary, trim(p_github_url), coalesce(p_external_links, '[]'::jsonb))
  on conflict (session_id) do update
    set work_summary   = excluded.work_summary,
        github_url     = excluded.github_url,
        external_links = excluded.external_links,
        revision_count = public.session_reports.revision_count + 1,
        updated_at     = now()
  returning * into v_report;

  update public.work_sessions
     set status = 'pending_approval', review_comment = null
   where id = p_session_id;

  return v_report;
end $$;

-- Exec review: approve | revise, with optional time adjustment (only downward trimming or correction up to 120).
create or replace function public.review_session(
  p_session_id       uuid,
  p_decision         text,          -- 'approve' | 'revise'
  p_comment          text default null,
  p_duration_minutes integer default null
) returns public.work_sessions
language plpgsql security definer set search_path = public as $$
declare
  v_row public.work_sessions;
begin
  if not public.is_exec() then raise exception 'Only Research Executives can review sessions' using errcode = '42501'; end if;
  if p_decision not in ('approve', 'revise') then raise exception 'Invalid decision'; end if;
  if p_decision = 'revise' and coalesce(char_length(trim(p_comment)), 0) < 5 then
    raise exception 'Please provide feedback (at least 5 characters) when requesting a revision';
  end if;
  if p_duration_minutes is not null and (p_duration_minutes < 0 or p_duration_minutes > 120) then
    raise exception 'Duration must be between 0 and 120 minutes';
  end if;

  select * into v_row from public.work_sessions where id = p_session_id for update;
  if not found then raise exception 'Session not found'; end if;
  if v_row.status <> 'pending_approval' then raise exception 'Session is not pending approval'; end if;

  update public.work_sessions
     set status           = case when p_decision = 'approve' then 'approved' else 'revision_required' end,
         review_comment   = nullif(trim(coalesce(p_comment, '')), ''),
         reviewed_by      = auth.uid(),
         reviewed_at      = now(),
         duration_minutes = coalesce(p_duration_minutes, duration_minutes),
         adjusted_by_exec = adjusted_by_exec or (p_duration_minutes is not null and p_duration_minutes <> duration_minutes)
   where id = p_session_id
   returning * into v_row;

  return v_row;
end $$;

-- Server-side sweep used by the Edge Function / pg_cron.
-- Auto-pauses every active session whose 2h window has elapsed.
create or replace function public.auto_pause_expired_sessions()
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  with updated as (
    update public.work_sessions
       set end_time         = expected_end_time,
           duration_minutes = 120,
           status           = 'auto_paused'
     where status = 'active' and expected_end_time <= now()
     returning 1
  )
  select count(*) into v_count from updated;
  return v_count;
end $$;

revoke all on function public.auto_pause_expired_sessions() from public, anon, authenticated;

-- ---------- Weekly progress views ----------
-- Week = Monday 00:00 in Asia/Dhaka. Change the zone if your department differs.
create or replace view public.weekly_progress
with (security_invoker = true) as
select
  u.id as user_id,
  u.full_name,
  u.email,
  u.role,
  u.weekly_target_minutes,
  coalesce(sum(s.duration_minutes) filter (where s.status = 'approved'), 0)::int         as approved_minutes,
  count(*) filter (where s.status = 'pending_approval')::int                              as pending_count,
  count(*) filter (where s.status in ('auto_paused','draft','revision_required'))::int    as needs_action_count
from public.users u
left join public.work_sessions s
  on s.user_id = u.id
 and s.start_time >= date_trunc('week', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'
where u.is_active
group by u.id;

grant select on public.weekly_progress to authenticated;

-- ---------- Realtime (optional, lets the exec queue update live) ----------
alter publication supabase_realtime add table public.work_sessions;

-- ---------- Bootstrap the first executive manually ----------
-- update public.users set role = 'EXEC', weekly_target_minutes = 480 where email = 'you@univ.edu';
