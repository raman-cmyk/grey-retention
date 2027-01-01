-- ONB-CLIENT-001 (owner request, 31 Dec 2026): what a new client needs from
-- GROS itself. Messages from the website's Contact and Book a demo forms are
-- kept and shown to the admins, and the design skill a client adds to their
-- own Claude is kept in a private bucket, handed out to store owners only.
--
-- The number is chosen at merge time (D24).

create table public.website_messages (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('contact','demo')),
  name text not null check (char_length(name) between 1 and 200),
  email text not null check (private.valid_email(email)),
  website text check (char_length(website) between 1 and 300),
  message text check (char_length(message) between 1 and 5000),
  best_time text check (best_time in ('morning','afternoon','evening')),
  time_zone text check (char_length(time_zone) between 1 and 100),
  -- The sender's connection, hashed by the server with a key and the day, for
  -- the hourly limit only. Cleared after a day.
  sender_hash text check (sender_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references public.profiles(id) on delete set null
);
create index website_messages_created on public.website_messages (created_at desc);
create index website_messages_email on public.website_messages (email, created_at desc);
create index website_messages_sender on public.website_messages (sender_hash) where sender_hash is not null;
create index website_messages_done_by on public.website_messages (done_by);
-- Only the commands below read or write it.
alter table public.website_messages enable row level security;
revoke all on public.website_messages from public, anon, authenticated, service_role;

-- Saves one message. The app's server calls it after checking the form.
-- False: too many from this address, this connection or everyone this hour.
create function public.save_website_message(
  message_kind text, sender_name text, sender_email text, store_website text default null,
  message_text text default null, good_time text default null, zone text default null, sender text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare address text := lower(btrim(sender_email));
begin
  -- One at a time, so two sends at once cannot both pass the count.
  perform pg_advisory_xact_lock(hashtext('website_messages'));
  update public.website_messages m set sender_hash = null
    where m.sender_hash is not null and m.created_at < now() - interval '1 day';
  if (select count(*) from public.website_messages m where m.email = address and m.created_at > now() - interval '1 hour') >= 5
     or (select count(*) from public.website_messages m where m.sender_hash = sender and m.created_at > now() - interval '1 hour') >= 10
     or (select count(*) from public.website_messages m where m.created_at > now() - interval '1 hour') >= 1000 then
    return false;
  end if;
  insert into public.website_messages (kind, name, email, website, message, best_time, time_zone, sender_hash)
  values (message_kind, btrim(sender_name), address, nullif(btrim(store_website), ''),
    nullif(btrim(message_text), ''), good_time, nullif(btrim(zone), ''), sender);
  return true;
end $$;
revoke all on function public.save_website_message(text,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.save_website_message(text,text,text,text,text,text,text,text) to service_role;

-- The open ones first, longest waiting first, so nothing hides behind newer
-- ones; then the newest answered ones.
create function public.admin_website_messages() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'open', (select count(*) from public.website_messages where done_at is null),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'kind', m.kind, 'name', m.name, 'email', m.email, 'website', m.website,
        'message', m.message, 'bestTime', m.best_time, 'timeZone', m.time_zone,
        'createdAt', m.created_at, 'doneAt', m.done_at)
        order by m.done_at is not null, case when m.done_at is null then m.created_at end, m.created_at desc), '[]')
      from (select * from public.website_messages order by done_at is not null, case when done_at is null then created_at end, created_at desc limit 200) m));
end $$;

create function public.admin_answer_website_message(message uuid, answered boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update public.website_messages
    set done_at = case when answered then now() end, done_by = case when answered then auth.uid() end
    where id = admin_answer_website_message.message and (done_at is null) = answered;
  if not found then
    raise exception 'Message changed' using errcode = 'PT409';
  end if;
end $$;

-- The design skill, as the zip Claude takes. Written by the server only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('claude-skills', 'claude-skills', false, 5000000, array['application/zip'])
  on conflict (id) do nothing;

-- Checks the super admin and writes the log just before the file is stored.
create function public.admin_note_claude_skill(file_bytes integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin(true);
  if file_bytes is null or file_bytes not between 1 and 5000000 then
    raise exception 'Invalid skill' using errcode = '23514';
  end if;
  perform private.admin_log('claude_skill_uploaded', null, 'design skill', jsonb_build_object('bytes', file_bytes));
end $$;

do $$ declare f text; begin
  foreach f in array array['public.admin_website_messages()',
    'public.admin_answer_website_message(uuid,boolean)', 'public.admin_note_claude_skill(integer)'] loop
    execute 'revoke all on function ' || f || ' from public, anon, service_role';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
