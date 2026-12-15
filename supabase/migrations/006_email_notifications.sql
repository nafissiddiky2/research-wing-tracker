-- =====================================================================
-- 006: Email members when
--   (a) an executive posts a notice  -> everyone, or members of the chosen fields
--   (b) a Principal Researcher assigns a task -> members of that field
-- Emails are sent by a small Google Apps Script web app (see apps-script/Code.gs).
-- Run ONCE in the Supabase SQL editor, after 002-005. Safe to re-run.
-- Nothing is sent until you add the 3 settings (step 2 in APPLY.md).
-- =====================================================================

create extension if not exists pg_net with schema extensions;

begin;

-- ---------- private settings (not readable from the browser) ----------
create table if not exists public.mail_settings (
  key   text primary key,
  value text not null
);
alter table public.mail_settings enable row level security;          -- no policies = no access
revoke all on public.mail_settings from anon, authenticated;

-- ---------- readable field names for the emails ----------
create or replace function public.field_label(f research_field)
returns text language sql immutable as $$
  select case f
    when 'QUANTUM_AI' then 'Quantum AI'
    when 'VLA'        then 'VLA'
    when 'HCI'        then 'HCI'
    when 'GREEN_AI'   then 'Green AI'
    when 'ALGO_OPT'   then 'Algorithm Optimization'
  end;
$$;

-- ---------- hands one email job to the Apps Script web app ----------
create or replace function public.send_mail_batch(
  p_kind text, p_subject text, p_heading text, p_body text, p_meta jsonb, p_recipients text[]
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_secret text;
  v_site text;
begin
  if p_recipients is null or cardinality(p_recipients) = 0 then return; end if;

  select value into v_url    from public.mail_settings where key = 'webhook_url';
  select value into v_secret from public.mail_settings where key = 'secret';
  select value into v_site   from public.mail_settings where key = 'site_url';
  if v_url is null or v_secret is null then return; end if;   -- not configured yet

  perform net.http_post(
    url     := v_url,
    body    := jsonb_build_object(
                 'secret', v_secret,
                 'kind', p_kind,
                 'subject', p_subject,
                 'heading', p_heading,
                 'body', p_body,
                 'meta', coalesce(p_meta, '[]'::jsonb),
                 'site_url', coalesce(v_site, ''),
                 'recipients', to_jsonb(p_recipients)
               ),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 15000
  );
end $$;

-- only the triggers below may call it, never the browser
revoke all on function public.send_mail_batch(text, text, text, text, jsonb, text[]) from public, anon, authenticated;

-- ---------- (a) new notice ----------
create or replace function public.notify_new_notice()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_emails   text[];
  v_author   text;
  v_audience text;
begin
  select array_agg(distinct u.email) into v_emails
    from public.users u
   where u.is_active
     and u.email is not null
     and u.id is distinct from new.created_by
     and (cardinality(new.fields) = 0
          or u.primary_field   = any (new.fields)
          or u.secondary_field = any (new.fields));

  select full_name into v_author from public.users where id = new.created_by;

  v_audience := case
    when cardinality(new.fields) = 0 then 'Everyone'
    else (select string_agg(public.field_label(f), ', ') from unnest(new.fields) as f)
  end;

  perform public.send_mail_batch(
    'notice',
    '[CAR Notice] ' || new.title,
    new.title,
    new.body,
    jsonb_build_array(
      jsonb_build_array('From', coalesce(v_author, 'Research Executive')),
      jsonb_build_array('For', v_audience)
    ),
    v_emails
  );
  return new;
exception when others then
  raise warning 'notice email failed: %', sqlerrm;   -- never block posting the notice
  return new;
end $$;

drop trigger if exists notices_email on public.notices;
create trigger notices_email after insert on public.notices
  for each row execute function public.notify_new_notice();

-- ---------- (b) new task from a Principal Researcher ----------
create or replace function public.notify_new_task()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_emails    text[];
  v_principal text;
begin
  -- the people who can pick the task up: assistants, engineers and executives in that field
  select array_agg(distinct u.email) into v_emails
    from public.users u
   where u.is_active
     and u.email is not null
     and u.role in ('RA', 'RE', 'EXEC')
     and u.id is distinct from new.created_by
     and (u.primary_field = new.field or u.secondary_field = new.field);

  select full_name into v_principal from public.users where id = new.created_by;

  perform public.send_mail_batch(
    'task',
    '[CAR Task] ' || public.field_label(new.field) || ': ' || new.title,
    'New task: ' || new.title,
    coalesce(nullif(btrim(new.description), ''), 'No description.'),
    jsonb_build_array(
      jsonb_build_array('Field', public.field_label(new.field)),
      jsonb_build_array('Assigned by', coalesce(v_principal, 'Principal Researcher')),
      jsonb_build_array('Due date', coalesce(to_char(new.due_date, 'DD Mon YYYY'), 'Not set'))
    ),
    v_emails
  );
  return new;
exception when others then
  raise warning 'task email failed: %', sqlerrm;     -- never block assigning the task
  return new;
end $$;

drop trigger if exists tasks_email on public.tasks;
create trigger tasks_email after insert on public.tasks
  for each row execute function public.notify_new_task();

commit;
