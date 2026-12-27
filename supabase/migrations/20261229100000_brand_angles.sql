-- ANGLE-001: the brand's angles. An angle is the reason to buy ("One pan
-- replaces five pots"), never a discount, a holiday or a joke.
--
-- * brand_angles: one row per reason found in the brand's past emails or
--   ads. Every row starts as a suggestion. Only the workspace owner may
--   approve, edit or refuse one, and nothing uses a row that is not
--   approved. A refused row stays, so the same reason is never suggested
--   again.
-- * klaviyo_campaigns gets five columns: the one angle of a sent email, its
--   offer and holiday kept apart from it, when it was read and how often a
--   read of it failed. The mirror's pull never writes them, so a tag
--   survives every pull.
-- * klaviyo_campaign_syncs gets the reader's own short lease and last try,
--   so two reads never run at once and a failed one waits.
--
-- Additive only. Nothing here reads or writes Klaviyo.

create function private.angle_key(words text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(lower(coalesce(words, '')), '[^[:alnum:]]+', ' ', 'g'))
$$;
revoke all on function private.angle_key(text) from public, anon, authenticated, service_role;

create table public.brand_angles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  -- The reason as it was first found, so an edited angle keeps its emails.
  found_key text not null check (length(found_key) between 3 and 140),
  words text not null check (length(btrim(words)) between 8 and 120 and words !~ '[[:cntrl:]]'),
  -- What the angle rests on: it picks the design that suits it.
  kind text not null default 'other' check (kind in ('ingredients','replaces','reviews','founder','other')),
  -- Who a niche angle is for; null when it fits every customer.
  niche text check (niche is null or (length(btrim(niche)) between 2 and 80 and niche !~ '[[:cntrl:]]')),
  found_in text not null check (found_in in ('emails','ads')),
  -- What the brand's ads show, copied from the owner's own paste.
  ad_source text check (ad_source in ('ads_manager','ads_library')),
  ad_count integer check (ad_count between 1 and 50),
  ad_spend numeric(14,2) check (ad_spend >= 0),
  ad_purchases integer check (ad_purchases >= 0),
  ad_purchase_value numeric(14,2) check (ad_purchase_value >= 0),
  ad_roas numeric(8,2) check (ad_roas >= 0),
  ad_currency text check (ad_currency ~ '^[A-Z]{3}$'),
  ad_from date,
  ad_to date,
  ad_read_at timestamptz,
  state text not null default 'suggested' check (state in ('suggested','approved','rejected')),
  revision integer not null default 1 check (revision > 0),
  decided_at timestamptz,
  decided_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint brand_angles_once unique (tenant_id, found_key),
  constraint brand_angles_tenant_id unique (tenant_id, id),
  constraint brand_angles_decided check ((state = 'suggested') = (decided_at is null)),
  constraint brand_angles_ads check ((ad_source is null) = (ad_count is null) and (ad_source is null) = (ad_read_at is null)),
  -- The Ads Library shows no sales, so it can never carry a number.
  constraint brand_angles_library_unproven check (
    ad_source = 'ads_manager'
    or (ad_spend is null and ad_purchases is null and ad_purchase_value is null and ad_roas is null)
  )
);
alter table public.brand_angles enable row level security;
create policy brand_angles_read on public.brand_angles for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.brand_angles from public, anon, authenticated, service_role;
grant select on public.brand_angles to authenticated, service_role;

alter table public.klaviyo_campaigns
  add column angle_id uuid,
  add column angle_offer text check (length(btrim(angle_offer)) between 1 and 120),
  add column angle_holiday text check (length(btrim(angle_holiday)) between 1 and 60),
  add column angle_read_at timestamptz,
  add column angle_tries smallint not null default 0 check (angle_tries between 0 and 3),
  add constraint klaviyo_campaigns_angle foreign key (tenant_id, angle_id)
    references public.brand_angles(tenant_id, id) on delete set null (angle_id);
create index klaviyo_campaigns_angle_unread on public.klaviyo_campaigns (tenant_id, angle_tries, send_at desc nulls last)
  where status = 'sent' and angle_read_at is null;
create index klaviyo_campaigns_angle_id on public.klaviyo_campaigns (tenant_id, angle_id) where angle_id is not null;

alter table public.klaviyo_campaign_syncs
  add column angles_lease_until timestamptz,
  add column angles_tried_at timestamptz,
  add column angles_reason text check (length(angles_reason) <= 80);

-- One reason, found again or for the first time. Its words, state and
-- decision are never touched here. Null when the words cannot be an angle,
-- or the brand already has 60 it did not refuse: one bad answer never costs
-- the others.
create function private.find_brand_angle(t uuid, p_words text, p_kind text, p_niche text, p_found_in text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  k text := private.angle_key(p_words);
  w text := btrim(p_words);
  who text := btrim(p_niche);
  found_id uuid;
begin
  if w is null or length(w) not between 8 and 120 or w ~ '[[:cntrl:]]' or length(k) not between 3 and 140 then
    return null;
  end if;
  -- The owner may have edited the words: the same reason under either text.
  select a.id into found_id from public.brand_angles a
    where a.tenant_id = t and (a.found_key = k or private.angle_key(a.words) = k)
    order by (a.found_key = k) desc, a.created_at, a.id limit 1;
  if found_id is not null then return found_id; end if;
  if (select count(*) from public.brand_angles a where a.tenant_id = t and a.state <> 'rejected') >= 60 then return null; end if;
  insert into public.brand_angles (tenant_id, found_key, words, kind, niche, found_in)
    values (t, k, w,
      case when p_kind in ('ingredients','replaces','reviews','founder') then p_kind else 'other' end,
      case when length(who) between 2 and 80 and who !~ '[[:cntrl:]]' then who end,
      p_found_in)
    returning id into found_id;
  return found_id;
end $$;
revoke all on function private.find_brand_angle(uuid, text, text, text, text) from public, anon, authenticated, service_role;

-- What the reader found in sent emails: each email's one angle (or none),
-- its offer and its holiday. An email already read, not sent or of another
-- workspace is left alone, so the same answer twice changes nothing.
create function public.record_email_angles(t uuid, emails jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  e jsonb;
  angle uuid;
  n integer := 0;
begin
  perform private.require_service();
  if emails is null or jsonb_typeof(emails) <> 'array' or jsonb_array_length(emails) not between 1 and 50 then
    raise exception 'Invalid email angles' using errcode = '23514';
  end if;
  -- Not "for update": the mirror's pull holds campaign rows and only checks
  -- that the tenant exists, so the two never wait for each other.
  perform 1 from public.tenants where id = t for no key update;
  if not found then raise exception 'Workspace unavailable' using errcode = '42501'; end if;
  for e in select value from jsonb_array_elements(emails) loop
    if jsonb_typeof(e) <> 'object' or coalesce(e->>'id', '') !~ '^[A-Za-z0-9]{1,64}$' then
      raise exception 'Invalid email angle' using errcode = '23514';
    end if;
    if not exists (
      select 1 from public.klaviyo_campaigns c
      where c.tenant_id = t and c.message_id = e->>'id' and c.status = 'sent' and c.angle_read_at is null
    ) then continue; end if;
    angle := null;
    if e->>'angle_id' is not null then
      select a.id into angle from public.brand_angles a where a.tenant_id = t and a.id = (e->>'angle_id')::uuid;
    elsif e->>'words' is not null then
      angle := private.find_brand_angle(t, e->>'words', e->>'kind', e->>'niche', 'emails');
    end if;
    update public.klaviyo_campaigns c
      set angle_id = angle,
          angle_offer = nullif(btrim(left(btrim(e->>'offer'), 120)), ''),
          angle_holiday = nullif(btrim(left(btrim(e->>'holiday'), 60)), ''),
          angle_read_at = now()
      where c.tenant_id = t and c.message_id = e->>'id' and c.status = 'sent' and c.angle_read_at is null;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.record_email_angles(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_email_angles(uuid, jsonb) to service_role;

-- Emails a read gave no usable answer for. After the third time an email
-- is read for good without an angle, so one can never hold up the others or
-- be paid for without end.
create function public.miss_email_angles(t uuid, message_ids text[])
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform private.require_service();
  if message_ids is null or cardinality(message_ids) not between 1 and 50 then
    raise exception 'Invalid emails' using errcode = '23514';
  end if;
  perform 1 from public.tenants where id = t for no key update;
  if not found then raise exception 'Workspace unavailable' using errcode = '42501'; end if;
  update public.klaviyo_campaigns c
    set angle_tries = c.angle_tries + 1,
        angle_read_at = case when c.angle_tries >= 2 then now() end
    where c.tenant_id = t and c.message_id = any(message_ids)
      and c.status = 'sent' and c.angle_read_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.miss_email_angles(uuid, text[]) from public, anon, authenticated;
grant execute on function public.miss_email_angles(uuid, text[]) to service_role;

-- What the owner pasted from his ads. New reasons are suggestions; a known
-- one only gets its newer ad numbers. An Ads Library read never replaces
-- numbers that came from Ads Manager. Answers how many the owner can see:
-- one he refused before stays refused and is not counted.
create function public.record_ad_angles(
  t uuid, source text, currency text, read_from date, read_to date, angles jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  a jsonb;
  angle uuid;
  n integer := 0;
begin
  perform private.require_member(t, true);
  if source is null or source not in ('ads_manager', 'ads_library')
    or angles is null or jsonb_typeof(angles) <> 'array' or jsonb_array_length(angles) not between 1 and 12 then
    raise exception 'Invalid ad angles' using errcode = '23514';
  end if;
  for a in select value from jsonb_array_elements(angles) loop
    if jsonb_typeof(a) <> 'object' or a->>'words' is null or a->>'ads' is null then
      raise exception 'Invalid ad angle' using errcode = '23514';
    end if;
    angle := private.find_brand_angle(t, a->>'words', a->>'kind', a->>'niche', 'ads');
    if angle is null then continue; end if;
    update public.brand_angles b
      set ad_source = record_ad_angles.source,
          ad_count = (a->>'ads')::integer,
          ad_spend = (a->>'spend')::numeric,
          ad_purchases = (a->>'purchases')::integer,
          ad_purchase_value = (a->>'purchase_value')::numeric,
          ad_roas = (a->>'roas')::numeric,
          ad_currency = record_ad_angles.currency,
          ad_from = read_from,
          ad_to = read_to,
          ad_read_at = now(),
          updated_at = now()
      where b.id = angle and b.tenant_id = t
        and not (record_ad_angles.source = 'ads_library' and b.ad_source is not distinct from 'ads_manager');
    if exists (select 1 from public.brand_angles b where b.id = angle and b.state <> 'rejected') then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.record_ad_angles(uuid, text, text, date, date, jsonb) from public, anon, service_role;
grant execute on function public.record_ad_angles(uuid, text, text, date, date, jsonb) to authenticated;

-- The owner's own decision on exactly the version he read: approve it, edit
-- its words, or "Not us". Editing never approves. At most six are approved.
create function public.decide_brand_angle(
  angle uuid, expected_revision integer, decision text,
  new_words text default null, new_niche text default null, new_kind text default null
) returns integer language plpgsql security definer set search_path = '' as $$
declare a public.brand_angles;
begin
  select * into a from public.brand_angles where id = angle;
  -- The tenant is locked first, and a stranger learns nothing.
  perform private.require_member(a.tenant_id, true);
  select * into a from public.brand_angles where id = angle for update;
  if not found then raise exception 'Access denied' using errcode = '42501'; end if;
  if a.revision is distinct from expected_revision or a.state = 'rejected' then
    raise exception 'This angle changed' using errcode = 'PT409';
  end if;
  if decision = 'approve' then
    if a.state <> 'approved' and (
      select count(*) from public.brand_angles b where b.tenant_id = a.tenant_id and b.state = 'approved'
    ) >= 6 then
      raise exception 'Six angles are approved' using errcode = 'PT409', detail = 'angle_limit';
    end if;
    update public.brand_angles set state = 'approved', decided_at = now(), decided_by = auth.uid(),
      revision = revision + 1, updated_at = now() where id = a.id returning * into a;
  elsif decision = 'reject' then
    update public.brand_angles set state = 'rejected', decided_at = now(), decided_by = auth.uid(),
      revision = revision + 1, updated_at = now() where id = a.id returning * into a;
  elsif decision = 'edit' then
    update public.brand_angles set words = btrim(new_words), niche = nullif(btrim(new_niche), ''),
      kind = coalesce(new_kind, kind),
      revision = revision + 1, updated_at = now() where id = a.id returning * into a;
  else
    raise exception 'Unknown decision' using errcode = '23514';
  end if;
  return a.revision;
end $$;
revoke all on function public.decide_brand_angle(uuid, integer, text, text, text, text) from public, anon, service_role;
grant execute on function public.decide_brand_angle(uuid, integer, text, text, text, text) to authenticated;
