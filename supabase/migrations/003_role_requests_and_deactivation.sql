-- =====================================================================
-- 003: role requests at sign-up (approved by executives) + member deactivation.
-- Run ONCE in the Supabase SQL editor, AFTER 002_fields_tasks_review.sql.
-- Safe to re-run: everything uses "if not exists" / "create or replace".
--
-- NOTE: do NOT re-run the old start_session() from the earlier chat message.
-- 002 already contains a start_session() that refuses deactivated users.
-- =====================================================================
begin;

-- ---------- role request column ----------
alter table public.users add column if not exists requested_role member_role;

alter table public.users drop constraint if exists requested_role_not_exec;
alter table public.users
  add constraint requested_role_not_exec check (requested_role is null or requested_role <> 'EXEC');

-- ---------- sign-up: 002's field handling + the requested role (RE / RP only) ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_p   text := new.raw_user_meta_data->>'primary_field';
  v_s   text := new.raw_user_meta_data->>'secondary_field';
  v_req text := new.raw_user_meta_data->>'requested_role';
  v_all text[] := enum_range(null::research_field)::text[];
  v_primary   research_field;
  v_secondary research_field;
begin
  if v_p = any(v_all) then v_primary := v_p::research_field; end if;
  if v_primary is not null and v_s = any(v_all) and v_s <> v_p then v_secondary := v_s::research_field; end if;

  insert into public.users
    (id, email, full_name, role, weekly_target_minutes, primary_field, secondary_field, requested_role)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    'RA', public.default_target_minutes('RA'), v_primary, v_secondary,
    case when v_req in ('RE', 'RP') then v_req::member_role else null end
  );
  return new;
end $$;

-- ---------- members may not edit requested_role themselves ----------
drop policy if exists "users_update_self" on public.users;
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
    and requested_role is not distinct from (select u.requested_role from public.users u where u.id = auth.uid())
  );

-- ---------- executive: approve / reject a role request ----------
-- remove the older 3-argument version from the earlier setup so the call is not ambiguous
drop function if exists public.review_role_request(uuid, text, member_role);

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
  raise exception 'That field already has a Research Principal. Change or deactivate them first.';
end $$;

grant execute on function public.review_role_request(uuid, text) to authenticated;

-- ---------- executive: change role / fields (002's version + clears a satisfied request) ----------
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
  raise exception 'That field already has a Research Principal';
end $$;

-- ---------- executive: deactivate / reactivate a member (history is kept) ----------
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
  raise exception 'That field already has an active Research Principal. Change one of them first.';
end $$;

grant execute on function public.set_member_active(uuid, boolean) to authenticated;

commit;
