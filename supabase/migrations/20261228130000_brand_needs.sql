-- ONB-201: what GROS needs, kept between checks.
--
-- 1. `brand_needs` keeps the last state of each need, so the owner is told
--    once when something that was ready breaks, and again only after it was
--    ready in between. The words come from `features/needs/registry.ts`.
-- 2. `claim_need_checks` hands each active workspace to the daily check once
--    a day.
-- 3. Photos whose failure reason has since been fixed get their tries back,
--    once per reader version (`photo_reader`), so there is no endless loop.
--    The photos stuck on `unsupported_image` are queued again here.
-- The number is chosen at merge time (D24).

create table public.brand_needs (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  need text not null check (need ~ '^[a-z_]{2,30}$'),
  state text not null check (state in ('ready', 'stand_in', 'needs_you', 'checking')),
  -- It was ready at some check, so leaving that state is a break.
  was_ready boolean not null default false,
  broken_at timestamptz,
  -- One id per break; the notice and its key hang on it.
  break_id uuid,
  told_at timestamptz,
  checked_at timestamptz not null default now(),
  changed_at timestamptz not null default now(),
  primary key (tenant_id, need),
  check ((broken_at is null) = (break_id is null)),
  check (told_at is null or break_id is not null)
);

create table public.brand_need_checks (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  claimed_at timestamptz,
  checked_at timestamptz
);

alter table public.brand_needs enable row level security;
alter table public.brand_need_checks enable row level security;
create policy brand_needs_read on public.brand_needs for select to authenticated
  using (private.is_active_member(tenant_id));
create policy brand_need_checks_read on public.brand_need_checks for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.brand_needs, public.brand_need_checks from public, anon, authenticated, service_role;
grant select on public.brand_needs, public.brand_need_checks to authenticated, service_role;

-- Workspaces whose daily check is due. A claim holds for an hour, so a crash
-- is tried again and two runs never check one workspace together.
create function public.claim_need_checks(max_rows integer)
returns setof uuid language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  if max_rows is null or max_rows not between 1 and 50 then
    raise exception 'Claim between 1 and 50 workspaces' using errcode = '22023';
  end if;
  insert into public.brand_need_checks (tenant_id)
    select w.id from public.tenants w where w.status = 'active'
    on conflict (tenant_id) do nothing;
  return query
  with due as (
    select c.tenant_id from public.brand_need_checks c
      join public.tenants w on w.id = c.tenant_id and w.status = 'active'
    where (c.checked_at is null or c.checked_at < now() - interval '20 hours')
      and (c.claimed_at is null or c.claimed_at < now() - interval '1 hour')
    order by c.checked_at nulls first, c.tenant_id
    limit max_rows
    for update of c skip locked
  )
  update public.brand_need_checks c set claimed_at = now()
    from due where c.tenant_id = due.tenant_id
    returning c.tenant_id;
end $$;
revoke all on function public.claim_need_checks(integer) from public, anon, authenticated;
grant execute on function public.claim_need_checks(integer) to service_role;

-- Saves one check. `results` is [{need, state, words}]; a need that could
-- not be read is left out and keeps its last state. A break that needs the
-- owner is told at once. A break GROS covers with a stand-in is told only if
-- a later check, at least 12 hours on, still finds it. Returns the needs told.
create function public.record_needs(t uuid, results jsonb)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  old public.brand_needs;
  key text;
  next_state text;
  words text;
  broke uuid;
  since timestamptz;
  told timestamptz;
  tell boolean;
  out_told text[] := '{}';
begin
  perform private.require_service();
  if t is null or jsonb_typeof(results) is distinct from 'array' or jsonb_array_length(results) > 40 then
    raise exception 'Invalid needs' using errcode = '23514';
  end if;
  perform 1 from public.tenants w where w.id = t and w.status = 'active' for share;
  if not found then
    raise exception 'Workspace unavailable' using errcode = '42501';
  end if;
  insert into public.brand_need_checks (tenant_id, checked_at) values (t, now())
    on conflict (tenant_id) do update set checked_at = now(), claimed_at = null;

  for r in select value from jsonb_array_elements(results) order by value->>'need' loop
    key := r->>'need';
    next_state := r->>'state';
    words := btrim(coalesce(r->>'words', ''));
    if key is null or key !~ '^[a-z_]{2,30}$'
      or coalesce(next_state, '') not in ('ready', 'stand_in', 'needs_you', 'checking')
      or length(words) not between 1 and 200 then
      raise exception 'Invalid need' using errcode = '23514';
    end if;
    select * into old from public.brand_needs n where n.tenant_id = t and n.need = key for update;
    broke := old.break_id;
    since := old.broken_at;
    told := old.told_at;
    if next_state = 'ready' then
      if broke is not null then
        update public.notifications set read_at = now()
          where tenant_id = t and event_key = 'need_stopped:' || broke and read_at is null;
      end if;
      broke := null; since := null; told := null;
    elsif next_state <> 'checking' and broke is null and coalesce(old.was_ready, false) then
      broke := gen_random_uuid(); since := now(); told := null;
    end if;
    tell := broke is not null and told is null
      and (next_state = 'needs_you' or (next_state = 'stand_in' and since < now() - interval '12 hours'));
    if tell then
      begin
        perform private.post_notice(t, 'need_stopped:' || broke, 'need_stopped:' || broke, 'need_stopped',
          broke, words, '/brand/needs');
        told := now();
        out_told := out_told || key;
      exception when others then
        raise warning 'Need notice not recorded (%)', sqlstate;
      end;
    end if;
    insert into public.brand_needs as n (tenant_id, need, state, was_ready, broken_at, break_id, told_at)
      values (t, key, next_state, next_state = 'ready', since, broke, told)
      on conflict (tenant_id, need) do update set
        state = excluded.state,
        was_ready = n.was_ready or excluded.was_ready,
        broken_at = excluded.broken_at, break_id = excluded.break_id, told_at = excluded.told_at,
        checked_at = now(),
        changed_at = case when n.state = excluded.state then n.changed_at else now() end;
  end loop;
  return out_told;
end $$;
revoke all on function public.record_needs(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_needs(uuid, jsonb) to service_role;

-- The reader version each photo last had a full set of tries under.
alter table public.brand_photo_checks
  add column photo_reader integer not null default 1 check (photo_reader between 1 and 1000);

-- Photos that used every try on a reason this reader version fixed get one
-- new set of tries. Never twice for one version.
create function public.revive_photo_checks(reader integer, codes text[], max_rows integer default 500)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform private.require_service();
  if reader is null or reader not between 2 and 1000 or codes is null or cardinality(codes) not between 1 and 20
    or max_rows is null or max_rows not between 1 and 1000 then
    raise exception 'Invalid photo reader' using errcode = '22023';
  end if;
  with stuck as (
    select c.tenant_id, c.url from public.brand_photo_checks c
    where c.status = 'failed' and c.attempts >= 4 and c.photo_reader < reader and c.error_code = any (codes)
    limit max_rows
    for update skip locked
  )
  update public.brand_photo_checks c
    set status = 'pending', attempts = 0, available_at = now(), error_code = null, photo_reader = reader
    from stuck where c.tenant_id = stuck.tenant_id and c.url = stuck.url;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.revive_photo_checks(integer, text[], integer) from public, anon, authenticated;
grant execute on function public.revive_photo_checks(integer, text[], integer) to service_role;

-- AVIF photos can be read since 18 December 2026 (reader version 2); the
-- ones that ran out of tries before that are queued again.
update public.brand_photo_checks
  set status = 'pending', attempts = 0, available_at = now(), error_code = null, photo_reader = 2
  where status = 'failed' and attempts >= 4 and error_code = 'unsupported_image';
