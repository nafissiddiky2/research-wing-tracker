-- =====================================================================
-- 004: (a) Research Engineers and Research Executives can also start the tasks
--          assigned by their field's Principal Researcher (shown in "My research").
--      (b) wording: "Principal Researcher" in error messages.
-- Run ONCE in the Supabase SQL editor, after 002 and 003. Safe to re-run.
-- =====================================================================
begin;

create or replace function public.is_assistant_in(f research_field)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users
                 where id = auth.uid() and role in ('RA', 'RE', 'EXEC') and is_active
                   and (primary_field = f or secondary_field = f));
$$;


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
  raise exception 'That field already has a Principal Researcher';
end $$;

create or replace function public.create_task(p_title text, p_description text default '', p_due_date date default null)
returns public.tasks language plpgsql security definer set search_path = public as $$
declare
  v_field research_field;
  v_row public.tasks;
begin
  select primary_field into v_field from public.users where id = auth.uid() and role = 'RP' and is_active;
  if not found then raise exception 'Only Principal Researchers can assign tasks' using errcode = '42501'; end if;
  if v_field is null then raise exception 'Choose your research field first'; end if;
  if coalesce(char_length(trim(p_title)), 0) < 3 then raise exception 'Task title must be at least 3 characters'; end if;

  insert into public.tasks (field, title, description, due_date, created_by)
  values (v_field, trim(p_title), trim(coalesce(p_description, '')), p_due_date, auth.uid())
  returning * into v_row;
  return v_row;
end $$;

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

  select * into v_row from public.users where id = p_user_id and is_active for update;
  if not found then raise exception 'Member not found or deactivated'; end if;
  if v_row.role = 'EXEC' and p_role <> 'EXEC'
     and not exists (select 1 from public.users where role = 'EXEC' and is_active and id <> p_user_id) then
    raise exception 'At least one Research Executive is required';
  end if;

  update public.users
     set role = p_role, primary_field = p_primary, secondary_field = p_secondary,
         weekly_target_minutes = case when role = p_role then weekly_target_minutes
                                      else public.default_target_minutes(p_role) end,
         requested_role = case when requested_role = p_role then null else requested_role end
   where id = p_user_id returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'That field already has a Principal Researcher';
end $$;

create or replace function public.review_role_request(p_user_id uuid, p_decision text)
returns public.users language plpgsql security definer set search_path = public as $$
declare
  v_row public.users;
begin
  if not public.is_exec() then
    raise exception 'Only Research Executives can manage roles' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception 'Invalid decision';
  end if;

  select * into v_row from public.users where id = p_user_id and is_active for update;
  if not found then raise exception 'Member not found or deactivated'; end if;

  if p_decision = 'reject' or v_row.requested_role is null then
    update public.users set requested_role = null where id = p_user_id returning * into v_row;
    return v_row;
  end if;

  update public.users
     set role = v_row.requested_role,
         requested_role = null,
         weekly_target_minutes = public.default_target_minutes(v_row.requested_role)
   where id = p_user_id
   returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'That field already has a Principal Researcher. Change or deactivate them first.';
end $$;

create or replace function public.set_member_active(p_user_id uuid, p_active boolean)
returns public.users language plpgsql security definer set search_path = public as $$
declare
  v_row public.users;
begin
  if not public.is_exec() then
    raise exception 'Only Research Executives can manage members' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You cannot deactivate yourself';
  end if;

  update public.users
     set is_active = p_active,
         requested_role = case when p_active then requested_role else null end
   where id = p_user_id
   returning * into v_row;
  if not found then raise exception 'Member not found'; end if;

  -- someone who just left must not keep a running timer: close it as a draft report
  if not p_active then
    update public.work_sessions
       set end_time = least(now(), expected_end_time),
           duration_minutes = least(120, greatest(0,
             floor(extract(epoch from (least(now(), expected_end_time) - start_time)) / 60)::int)),
           status = 'draft'::session_status
     where user_id = p_user_id and status = 'active';
  end if;

  return v_row;
exception when unique_violation then
  raise exception 'That field already has an active Principal Researcher. Change one of them first.';
end $$;

commit;
