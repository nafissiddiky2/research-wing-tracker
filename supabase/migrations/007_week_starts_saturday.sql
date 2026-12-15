-- The week now starts on Saturday 00:00 (Asia/Dhaka) and ends on Friday night.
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
 and s.start_time >= (
       date_trunc('day', now() at time zone 'Asia/Dhaka')
       - (((extract(dow from now() at time zone 'Asia/Dhaka'))::int + 1) % 7) * interval '1 day'
     ) at time zone 'Asia/Dhaka'
where u.is_active
group by u.id;

grant select on public.weekly_progress to authenticated;
notify pgrst, 'reload schema';
