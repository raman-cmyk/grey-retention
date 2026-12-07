-- GROS-INS-003 (owner request of 4 Dec 2026). The competitor inspiration
-- tools the platform team asked for on Admin > Inbox, and GROS's best picks
-- on Inspiration.
--
-- * Best picks: the team picks the best competitor emails by hand, each
--   with one sentence on why (shown to every store). Stores read them with
--   the server's client only (`competitor_best_picks` is not readable by
--   members); the app still applies the Observer brand rating, the store's
--   hidden brands and its kind (real or sample) before showing one.
-- * Design or Text: each email is sorted by a rule (images carrying the
--   words, or mostly words). The team can correct one (`format_override`);
--   null keeps the rule.
-- * Remove: the team takes one email out of every store's Inspiration and
--   out of the emails a build may follow (`removed_at`). It stays stored
--   (sections, blueprints and library blocks point at it) and can be put
--   back. Removing an email drops its best pick.
-- * Two reads for the admin page, counted in the database: the real brands
--   stores follow or asked for, with which stores; and every sender domain
--   the inbox has seen, with its emails and the brands they went to.
--
-- Every command is a platform admin's (42501 otherwise). None touches a
-- workspace, so no tenant lock is taken. The number is chosen at merge
-- time (D24).

alter table public.competitor_emails
  add column format_override text check (format_override in ('design', 'text')),
  add column removed_at timestamptz,
  add column removed_by uuid references public.profiles(id),
  add constraint competitor_emails_removed_by check ((removed_at is null) = (removed_by is null));

-- Inspiration and the build's readers skip removed emails.
create index competitor_emails_removed on public.competitor_emails (removed_at) where removed_at is not null;

create table public.competitor_best_picks (
  email_id uuid primary key references public.competitor_emails(id),
  note text not null check (char_length(btrim(note)) between 1 and 200 and note = btrim(note)),
  picked_by uuid not null references public.profiles(id),
  picked_at timestamptz not null default now()
);
create index competitor_best_picks_latest on public.competitor_best_picks (picked_at desc);
alter table public.competitor_best_picks enable row level security;
create policy operator_read on public.competitor_best_picks for select to authenticated using (private.is_operator());
revoke all on public.competitor_best_picks from public, anon;
revoke insert, update, delete, truncate, references, trigger on public.competitor_best_picks from authenticated;
grant select on public.competitor_best_picks to authenticated;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.competitor_best_picks from public, anon, authenticated';
  end if;
end $$;

-- Correct an email's Design or Text (null: back to the rule).
create or replace function public.admin_set_email_format(email uuid, format text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_operator() then raise exception 'Platform admin required' using errcode = '42501'; end if;
  if format is not null and format not in ('design', 'text') then
    raise exception 'Choose Design or Text' using errcode = '23514';
  end if;
  update public.competitor_emails set format_override = format where id = email;
  if not found then raise exception 'Email not found' using errcode = 'PT409'; end if;
end $$;

-- Take an email out of Inspiration (and its best pick), or put it back.
create or replace function public.admin_set_email_removed(email uuid, removed boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.competitor_emails;
begin
  if not private.is_operator() then raise exception 'Platform admin required' using errcode = '42501'; end if;
  if removed is null then raise exception 'Say remove or restore' using errcode = '23514'; end if;
  select * into e from public.competitor_emails where id = email for update;
  if e.id is null then raise exception 'Email not found' using errcode = 'PT409'; end if;
  if removed then
    -- Removed once: a second click keeps the first time and person.
    if e.removed_at is null then
      update public.competitor_emails set removed_at = now(), removed_by = auth.uid() where id = email;
    end if;
    delete from public.competitor_best_picks where email_id = email;
  else
    update public.competitor_emails set removed_at = null, removed_by = null where id = email;
  end if;
end $$;

-- Pick an email (or change why), never a removed one.
create or replace function public.admin_set_best_pick(email uuid, note text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.competitor_emails; clean text := btrim(coalesce(note, ''));
begin
  if not private.is_operator() then raise exception 'Platform admin required' using errcode = '42501'; end if;
  if char_length(clean) not between 1 and 200 then
    raise exception 'Say in one sentence (at most 200 characters) why it is a best pick' using errcode = '23514';
  end if;
  select * into e from public.competitor_emails where id = email for update;
  if e.id is null then raise exception 'Email not found' using errcode = 'PT409'; end if;
  if e.removed_at is not null then
    raise exception 'This email was removed from Inspiration. Restore it first' using errcode = 'PT409';
  end if;
  insert into public.competitor_best_picks (email_id, note, picked_by) values (email, clean, auth.uid())
  on conflict (email_id) do update set note = excluded.note, picked_by = excluded.picked_by, picked_at = now();
end $$;

create or replace function public.admin_unset_best_pick(email uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_operator() then raise exception 'Platform admin required' using errcode = '42501'; end if;
  delete from public.competitor_best_picks where email_id = email;
end $$;

-- The real brands stores follow (requests included): its status, how many
-- emails Observer's people approved, and which stores follow it since
-- when. Requests first, then brands waiting for an approved email.
create or replace function public.admin_followed_brands()
returns table (capture_id uuid, domain text, brand_name text, subscription_status text,
  pending_since timestamptz, approved integer, workspaces jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_operator() then raise exception 'Platform admin required' using errcode = '42501'; end if;
  return query
    select c.id, c.domain, c.brand_name, c.subscription_status, c.pending_since,
      (select count(*)::integer from public.inbox_messages m
        where m.capture_id = c.id and not m.synthetic and m.state = 'assigned'
          and m.transport_id like 'observer:%') as approved,
      (select jsonb_agg(jsonb_build_object('name', w.name, 'since', s.created_at) order by s.created_at, w.name)
        from public.competitor_subscriptions s join public.tenants w on w.id = s.tenant_id
        where s.capture_id = c.id and s.active) as workspaces
    from public.competitor_captures c
    where not c.synthetic
      and exists (select 1 from public.competitor_subscriptions s where s.capture_id = c.id and s.active)
    -- 6: approved emails (a column number, so no name can be taken for another).
    order by case c.subscription_status when 'pending' then 0 else 1 end, 6, c.pending_since desc nulls last, c.domain
    limit 500;
end $$;

-- Every sender domain the inbox has seen: its emails, those still waiting
-- for a brand, its latest, and the brands its emails went to.
create or replace function public.admin_inbox_senders()
returns table (sender text, emails integer, waiting integer, last_received_at timestamptz, brands text[], synthetic boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_operator() then raise exception 'Platform admin required' using errcode = '42501'; end if;
  return query
    select m.from_domain,
      count(*)::integer,
      (count(*) filter (where m.state = 'unassigned'))::integer,
      max(m.received_at),
      coalesce(array_agg(distinct coalesce(c.brand_name, c.domain)) filter (where c.id is not null), '{}'),
      bool_and(m.synthetic)
    from public.inbox_messages m
    left join public.competitor_captures c on c.id = m.capture_id
    where m.from_domain is not null
    group by m.from_domain
    order by max(m.received_at) desc, m.from_domain
    limit 300;
end $$;

revoke all on function public.admin_set_email_format(uuid, text) from public, anon;
revoke all on function public.admin_set_email_removed(uuid, boolean) from public, anon;
revoke all on function public.admin_set_best_pick(uuid, text) from public, anon;
revoke all on function public.admin_unset_best_pick(uuid) from public, anon;
revoke all on function public.admin_followed_brands() from public, anon;
revoke all on function public.admin_inbox_senders() from public, anon;
grant execute on function public.admin_set_email_format(uuid, text) to authenticated;
grant execute on function public.admin_set_email_removed(uuid, boolean) to authenticated;
grant execute on function public.admin_set_best_pick(uuid, text) to authenticated;
grant execute on function public.admin_unset_best_pick(uuid) to authenticated;
grant execute on function public.admin_followed_brands() to authenticated;
grant execute on function public.admin_inbox_senders() to authenticated;
