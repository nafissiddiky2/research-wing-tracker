-- =====================================================================
-- 002: research fields, principal task assignment, RE review access,
--      no weekly goal for Research Principals.
-- Run ONCE in the Supabase SQL editor, after the original schema.sql.
-- =====================================================================
begin;

create type research_field as enum ('QUANTUM_AI', 'VLA', 'HCI', 'GREEN_AI', 'ALGO_OPT');
create type task_status as enum ('open', 'closed');

-- ---------- fields on users: one required (enforced by app + RPCs), second optional ----------
alter table public.users
  add column primary_field   research_field,
  add column secondary_field research_field,
  add constraint users_fields_valid check (
    secondary_field is null or (primary_field is not null and secondary_field <> primary_field)
  );

-- A principal leads their PRIMARY field. One active principal per field.
create unique index one_principal_per_field
  on public.users(primary_field) where role = 'RP' and is_active;

-- ---------- Research Principals have no weekly goal ----------
create or replace function public.default_target_minutes(r member_role)
returns integer language sql immutable as $$
  select case r when 'RA' then 600 when 'RE' then 720 when 'RP' then 0 when 'EXEC' then 480 end;
$$;

create or replace function public.enforce_role_target()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.role = 'RP' then
    new.weekly_target_minutes := 0;
  elsif tg_op = 'UPDATE' and old.role = 'RP' and new.weekly_target_minutes = 0 then
    new.weekly_target_minutes := public.default_target_minutes(new.role);
  end if;
  return new;
end $$;

create trigger users_enforce_role_target
  before insert or update on public.users
  for each row execute function public.enforce_role_target();

update public.users set weekly_target_minutes = 0 where role = 'RP';

-- ---------- signup: store the chosen fields ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_p text := new.raw_user_meta_data->>'primary_field';
  v_s text := new.raw_user_meta_data->>'secondary_field';
  v_all text[] := enum_range(null::research_field)::text[];
  v_primary research_field;
  v_secondary research_field;
begin
  if v_p = any(v_all) then v_primary := v_p::research_field; end if;
  if v_primary is not null and v_s = any(v_all) and v_s <> v_p then v_secondary := v_s::research_field; end if;

  insert into public.users (id, email, full_name, role, weekly_target_minutes, primary_field, secondary_field)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    'RA', public.default_target_minutes('RA'), v_primary, v_secondary
  );
  return new;
end $$;

-- ---------- helpers ----------
create or replace function public.can_review()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where id = auth.uid() and role in ('EXEC', 'RE') and is_active);
$$;

create or replace function public.leads_field(f research_field)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users
                 where id = auth.uid() and role = 'RP' and is_active and primary_field = f);
$$;

create or replace function public.is_assistant_in(f research_field)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users
                 where id = auth.uid() and role = 'RA' and is_active
                   and (primary_field = f or secondary_field = f));
$$;

-- Members may not edit role / target / active / fields directly; fields go through set_my_fields().
drop policy "users_update_self" on public.users;
create policy "users_update_self" on public.users
  for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (select u.role from public.users u where u.id = auth.uid())
    and weekly_target_minutes = (select u.weekly_target_minutes from public.users u where u.id = auth.uid())
    and is_active = (select u.is_active from public.users u where u.id = auth.uid())
    and primary_field is not distinct from (select u.primary_field from public.users u where u.id = auth.uid())
    and secondary_field is not distinct from (select u.secondary_field from public.users u where u.id = auth.uid())
  );

create or replace function public.set_my_fields(p_primary research_field, p_secondary research_field default null)
returns public.users language plpgsql security definer set search_path = public as $$
declare
  v_me public.users;
begin
  select * into v_me from public.users where id = auth.uid() and is_active for update;
  if not found then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if p_primary is null then raise exception 'Choose at least one research field'; end if;
  if p_primary = p_secondary then raise exception 'The two fields must be different'; end if;
  if v_me.role = 'RP' and v_me.primary_field is not null and v_me.primary_field <> p_primary then
    raise exception 'Only a Research Executive can change the field a principal leads';
  end if;

  update public.users set primary_field = p_primary, secondary_field = p_secondary
   where id = v_me.id returning * into v_me;
  return v_me;
exception when unique_violation then
  raise exception 'That field already has a Research Principal';
end $$;

-- Executive: change a member's role and fields.
create or replace function public.admin_update_member(
  p_user_id uuid, p_role member_role,
  p_primary research_field, p_secondary research_field default null
) returns public.users language plpgsql security definer set search_path = public as $$
declare
  v_row public.users;
begin
  if not public.is_exec() then raise exception 'Only Research Executives can manage members' using errcode = '42501'; end if;
  if p_primary is null then raise exception 'Choose at least one research field'; end if;
  if p_primary = p_secondary then raise exception 'The two fields must be different'; end if;

  select * into v_row from public.users where id = p_user_id for update;
  if not found then raise exception 'Member not found'; end if;
  if v_row.role = 'EXEC' and p_role <> 'EXEC'
     and not exists (select 1 from public.users where role = 'EXEC' and is_active and id <> p_user_id) then
    raise exception 'At least one Research Executive is required';
  end if;

  update public.users
     set role = p_role, primary_field = p_primary, secondary_field = p_secondary,
         weekly_target_minutes = case when role = p_role then weekly_target_minutes
                                      else public.default_target_minutes(p_role) end
   where id = p_user_id returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'That field already has a Research Principal';
end $$;

-- ---------- tasks ----------
create table public.tasks (
  id          uuid primary key default gen_random_uuid(),
  field       research_field not null,
  title       text not null check (char_length(title) between 3 and 200),
  description text not null default '' check (char_length(description) <= 5000),
  due_date    date,
  status      task_status not null default 'open',
  created_by  uuid not null references public.users(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index tasks_field_idx on public.tasks(field, status, created_at desc);

alter table public.work_sessions
  add column field   research_field,
  add column task_id uuid references public.tasks(id) on delete set null;
create index work_sessions_task_idx on public.work_sessions(task_id);

alter table public.tasks enable row level security;
create policy "tasks_select" on public.tasks
  for select to authenticated using (
    public.can_review() or public.leads_field(field) or public.is_assistant_in(field)
  );
revoke insert, update, delete on public.tasks from authenticated, anon;
grant select on public.tasks to authenticated;

-- A principal's task always goes to the field they lead (not chosen by the client).
create or replace function public.create_task(p_title text, p_description text default '', p_due_date date default null)
returns public.tasks language plpgsql security definer set search_path = public as $$
declare
  v_field research_field;
  v_row public.tasks;
begin
  select primary_field into v_field from public.users where id = auth.uid() and role = 'RP' and is_active;
  if not found then raise exception 'Only Research Principals can assign tasks' using errcode = '42501'; end if;
  if v_field is null then raise exception 'Choose your research field first'; end if;
  if coalesce(char_length(trim(p_title)), 0) < 3 then raise exception 'Task title must be at least 3 characters'; end if;

  insert into public.tasks (field, title, description, due_date, created_by)
  values (v_field, trim(p_title), trim(coalesce(p_description, '')), p_due_date, auth.uid())
  returning * into v_row;
  return v_row;
end $$;

create or replace function public.set_task_status(p_task_id uuid, p_status task_status)
returns public.tasks language plpgsql security definer set search_path = public as $$
declare
  v_row public.tasks;
begin
  select * into v_row from public.tasks where id = p_task_id for update;
  if not found or not public.leads_field(v_row.field) then
    raise exception 'Only the principal of this field can change the task' using errcode = '42501';
  end if;
  update public.tasks set status = p_status where id = p_task_id returning * into v_row;
  return v_row;
end $$;

-- ---------- start_session: now linked to a field, optionally to an assigned task ----------
drop function public.start_session(text);
create function public.start_session(
  p_task_title text default null,
  p_task_id    uuid default null,
  p_field      research_field default null
) returns public.work_sessions
language plpgsql security definer set search_path = public as $$
declare
  v_me    public.users;
  v_task  public.tasks;
  v_title text := trim(coalesce(p_task_title, ''));
  v_field research_field;
  v_row   public.work_sessions;
begin
  select * into v_me from public.users where id = auth.uid() and is_active;
  if not found then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if v_me.primary_field is null then raise exception 'Choose your research field first'; end if;

  if p_task_id is not null then
    select * into v_task from public.tasks where id = p_task_id and status = 'open';
    if not found or not public.is_assistant_in(v_task.field) then
      raise exception 'This task is not available to you';
    end if;
    v_title := v_task.title;
    v_field := v_task.field;
  else
    v_field := coalesce(p_field, v_me.primary_field);
    if v_field <> v_me.primary_field and v_field is distinct from v_me.secondary_field then
      raise exception 'You can only log work in your own research fields';
    end if;
  end if;

  if char_length(v_title) < 3 then raise exception 'Task title must be at least 3 characters'; end if;

  if exists (select 1 from public.work_sessions
             where user_id = v_me.id and status in ('active', 'auto_paused', 'draft')) then
    raise exception 'REPORT_REQUIRED: submit your pending report before starting a new session';
  end if;

  insert into public.work_sessions (user_id, task_title, start_time, expected_end_time, field, task_id)
  values (v_me.id, v_title, now(), now() + interval '2 hours', v_field, p_task_id)
  returning * into v_row;
  return v_row;
end $$;

-- ---------- review: Executives AND Research Engineers, never your own report ----------
create or replace function public.review_session(
  p_session_id       uuid,
  p_decision         text,
  p_comment          text default null,
  p_duration_minutes integer default null
) returns public.work_sessions
language plpgsql security definer set search_path = public as $$
declare
  v_row public.work_sessions;
begin
  if not public.can_review() then
    raise exception 'Only Research Executives and Research Engineers can review reports' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approve', 'revise') then raise exception 'Invalid decision'; end if;
  if p_decision = 'revise' and coalesce(char_length(trim(p_comment)), 0) < 5 then
    raise exception 'Please provide feedback (at least 5 characters) when requesting a revision';
  end if;
  if p_duration_minutes is not null and (p_duration_minutes < 0 or p_duration_minutes > 120) then
    raise exception 'Duration must be between 0 and 120 minutes';
  end if;

  select * into v_row from public.work_sessions where id = p_session_id for update;
  if not found then raise exception 'Session not found'; end if;
  if v_row.user_id = auth.uid() then raise exception 'You cannot review your own report' using errcode = '42501'; end if;
  if v_row.status <> 'pending_approval' then raise exception 'Session is not pending approval'; end if;

  update public.work_sessions
     set status           = (case when p_decision = 'approve' then 'approved' else 'revision_required' end)::session_status,
         review_comment   = nullif(trim(coalesce(p_comment, '')), ''),
         reviewed_by      = auth.uid(),
         reviewed_at      = now(),
         duration_minutes = coalesce(p_duration_minutes, duration_minutes),
         adjusted_by_exec = adjusted_by_exec or (p_duration_minutes is not null and p_duration_minutes <> duration_minutes)
   where id = p_session_id
   returning * into v_row;
  return v_row;
end $$;

-- ---------- visibility ----------
drop policy "sessions_select_own_or_exec" on public.work_sessions;
create policy "sessions_select" on public.work_sessions
  for select to authenticated using (
    user_id = auth.uid()
    or public.can_review()
    or (task_id is not null and public.leads_field(field))
  );

-- A report is visible exactly when its session is (work_sessions RLS applies inside).
drop policy "reports_select_own_or_exec" on public.session_reports;
create policy "reports_select" on public.session_reports
  for select to authenticated using (
    exists (select 1 from public.work_sessions s where s.id = session_id)
  );

-- ---------- weekly progress: expose fields (new columns appended at the end) ----------
create or replace view public.weekly_progress
with (security_invoker = true) as
select
  u.id as user_id, u.full_name, u.email, u.role, u.weekly_target_minutes,
  coalesce(sum(s.duration_minutes) filter (where s.status = 'approved'), 0)::int      as approved_minutes,
  count(*) filter (where s.status = 'pending_approval')::int                           as pending_count,
  count(*) filter (where s.status in ('auto_paused','draft','revision_required'))::int as needs_action_count,
  u.primary_field, u.secondary_field
from public.users u
left join public.work_sessions s
  on s.user_id = u.id
 and s.start_time >= date_trunc('week', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'
where u.is_active
group by u.id;

grant select on public.weekly_progress to authenticated;

alter publication supabase_realtime add table public.tasks;

commit;
