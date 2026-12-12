-- =====================================================================
-- 005: Notice board.
-- Executives post notices for everyone or for specific research fields.
-- Members only see notices addressed to them (RLS enforces this in the database).
-- Run ONCE in the Supabase SQL editor, after 002-004. Safe to re-run.
-- =====================================================================
begin;

create table if not exists public.notices (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(btrim(title)) between 3 and 150),
  body        text not null check (char_length(btrim(body)) between 1 and 5000),
  fields      research_field[] not null default '{}',   -- empty = everyone
  pinned      boolean not null default false,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  constraint notices_created_by_fkey
    foreign key (created_by) references public.users(id) on delete set null
);

create index if not exists notices_order_idx on public.notices (pinned desc, created_at desc);

alter table public.notices enable row level security;

-- read: executives see everything; others see notices for everyone or for one of their fields
drop policy if exists "notices_select" on public.notices;
create policy "notices_select" on public.notices
  for select to authenticated
  using (
    public.is_exec()
    or exists (
      select 1 from public.users u
      where u.id = auth.uid() and u.is_active
        and (
          cardinality(notices.fields) = 0
          or u.primary_field   = any (notices.fields)
          or u.secondary_field = any (notices.fields)
        )
    )
  );

-- write: executives only
drop policy if exists "notices_insert_exec" on public.notices;
create policy "notices_insert_exec" on public.notices
  for insert to authenticated
  with check (public.is_exec() and created_by = auth.uid());

drop policy if exists "notices_update_exec" on public.notices;
create policy "notices_update_exec" on public.notices
  for update to authenticated
  using (public.is_exec())
  with check (public.is_exec());

drop policy if exists "notices_delete_exec" on public.notices;
create policy "notices_delete_exec" on public.notices
  for delete to authenticated
  using (public.is_exec());

grant select, insert, delete on public.notices to authenticated;
grant update (title, body, fields, pinned) on public.notices to authenticated;

commit;

-- make the API see the new table and its relationship right away
notify pgrst, 'reload schema';
