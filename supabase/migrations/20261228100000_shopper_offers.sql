-- POP-OFFER-202: the offer a new visitor gets, chosen by the owner while
-- setting up (and changed later in Brand). Percent codes stay in
-- `discount_codes`; the other offers a store gives (money off, free
-- shipping, a gift, early access) are kept here, each with what it costs
-- the store per order and, when it has one, its real code. The owner's
-- limits are the biggest discount (`brand_offers`) for percents and
-- `max_cost` for everything else. Owners and admins change them, through
-- the commands below only; every active member reads them.

create table public.shopper_offers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kind text not null check (kind in ('amount', 'shipping', 'gift', 'access')),
  -- The words shoppers see ("Free lip balm"). A percent is never typed
  -- here: percents live in discount_codes, under the biggest discount.
  label text not null check (length(label) between 2 and 24 and label = btrim(label) and label !~ '[%<>{}[:cntrl:]]'),
  -- Null: the store applies it by itself, or there is nothing to enter.
  code text check (code is null or code ~ '^[A-Za-z0-9_-]{3,40}$'),
  cost numeric(10, 2) not null check (cost between 0 and 100000),
  status text not null default 'active' check (status in ('active', 'retired')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  check ((status = 'retired') = (retired_at is not null))
);
create unique index shopper_offers_active_label on public.shopper_offers (tenant_id, lower(label)) where status = 'active';
create unique index shopper_offers_active_code on public.shopper_offers (tenant_id, upper(code)) where status = 'active' and code is not null;

create table public.offer_plans (
  tenant_id uuid primary key references public.tenants(id),
  -- The most one offer may cost per order; null: only offers that cost nothing.
  max_cost numeric(10, 2) check (max_cost between 0 and 100000),
  never_discount text[] not null default '{}' check (never_discount <@ array['gift_cards', 'sale_items', 'new_products']::text[]),
  -- What a new visitor gets: one percent code, one offer, or nothing.
  new_visitor text not null check (new_visitor in ('code', 'offer', 'none')),
  new_visitor_code uuid references public.discount_codes(id),
  new_visitor_offer uuid references public.shopper_offers(id),
  revision integer not null default 1 check (revision >= 1),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check ((new_visitor = 'code') = (new_visitor_code is not null)),
  check ((new_visitor = 'offer') = (new_visitor_offer is not null))
);

-- Another offer for some shoppers; a group without a row gets the new
-- visitor's offer. `leaving`: a computer visitor closing the page with an
-- empty cart. `big_cart`: at least `over_amount` in the cart, in the store's
-- own currency. `bought`: signed in to their customer account.
create table public.offer_groups (
  tenant_id uuid not null references public.offer_plans(tenant_id),
  shopper_group text not null check (shopper_group in ('leaving', 'big_cart', 'bought')),
  code_id uuid references public.discount_codes(id),
  offer_id uuid references public.shopper_offers(id),
  over_amount numeric(10, 2) check (over_amount > 0 and over_amount <= 100000),
  primary key (tenant_id, shopper_group),
  check ((code_id is null) <> (offer_id is null)),
  check ((shopper_group = 'big_cart') = (over_amount is not null))
);

-- What a sign-up was promised: {group, label, code}. The welcome email
-- sends exactly this, also when the sign-up reaches Klaviyo later.
alter table public.popup_signups add column offer jsonb check (offer is null or jsonb_typeof(offer) = 'object');

alter table public.shopper_offers enable row level security;
alter table public.offer_plans enable row level security;
alter table public.offer_groups enable row level security;
create policy shopper_offers_member_read on public.shopper_offers for select to authenticated
  using (private.is_active_member(tenant_id) or private.is_operator());
create policy offer_plans_member_read on public.offer_plans for select to authenticated
  using (private.is_active_member(tenant_id) or private.is_operator());
create policy offer_groups_member_read on public.offer_groups for select to authenticated
  using (private.is_active_member(tenant_id) or private.is_operator());

revoke all on public.shopper_offers, public.offer_plans, public.offer_groups from public, anon, authenticated;
grant select on public.shopper_offers, public.offer_plans, public.offer_groups to authenticated;
grant select on public.shopper_offers, public.offer_plans, public.offer_groups to service_role;
revoke insert, update, delete, truncate, references, trigger on public.shopper_offers, public.offer_plans, public.offer_groups from service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.shopper_offers, public.offer_plans, public.offer_groups from public, anon, authenticated, service_role';
  end if;
end $$;

-- An offer the store may give now: active, and within the cost limit.
create function private.shopper_offer_ok(t uuid, offer uuid, limit_cost numeric) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.shopper_offers s
    where s.tenant_id = t and s.id = offer and s.status = 'active'
      and (s.cost = 0 or s.cost <= coalesce(limit_cost, 0)));
$$;
revoke all on function private.shopper_offer_ok(uuid, uuid, numeric) from public, anon, authenticated;

-- A percent code the store may give now: active, not ended, within the
-- biggest discount and the margin floor.
create function private.offer_code_ok(t uuid, code uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.discount_codes d
    where d.tenant_id = t and d.id = offer_code_ok.code and d.status = 'active'
      and (d.expires_at is null or d.expires_at > now())
      and d.percent <= private.popup_discount_cap(t));
$$;
revoke all on function private.offer_code_ok(uuid, uuid) from public, anon, authenticated;

-- Adds an offer that is not a percent. The same words or code twice, or
-- more than 50 active offers, is refused.
create function public.add_shopper_offer(t uuid, kind text, label text, code text, cost numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare rid uuid; l text := btrim(label); c text := nullif(btrim(code), '');
begin
  perform private.require_offer_editor(t);
  if cost is null then raise exception 'What it costs is needed' using errcode = '23514'; end if;
  if exists (select 1 from public.shopper_offers s where s.tenant_id = t and s.status = 'active' and lower(s.label) = lower(l)) then
    raise exception 'Offer already added' using errcode = 'PT409', detail = 'duplicate_offer';
  end if;
  if c is not null and (
    exists (select 1 from public.shopper_offers s where s.tenant_id = t and s.status = 'active' and upper(s.code) = upper(c))
    or exists (select 1 from public.discount_codes d where d.tenant_id = t and d.status = 'active' and upper(d.code) = upper(c))) then
    raise exception 'Code already added' using errcode = 'PT409', detail = 'duplicate_code';
  end if;
  if (select count(*) from public.shopper_offers s where s.tenant_id = t and s.status = 'active') >= 50 then
    raise exception 'Too many offers' using errcode = 'PT409', detail = 'too_many_offers';
  end if;
  insert into public.shopper_offers (tenant_id, kind, label, code, cost, created_by)
  values (t, add_shopper_offer.kind, l, c, add_shopper_offer.cost, auth.uid()) returning id into rid;
  return rid;
end $$;

-- Retires an offer: new popups stop using it at once. Twice is fine.
create function public.retire_shopper_offer(offer_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  select s.tenant_id into t from public.shopper_offers s where s.id = offer_id;
  if t is null then raise exception 'Access denied' using errcode = '42501'; end if;
  perform private.require_offer_editor(t);
  update public.shopper_offers set status = 'retired', retired_at = now() where id = offer_id and status = 'active';
end $$;

-- "Confirm offers": both limits, what is never discounted and what a new
-- visitor gets, saved together or not at all. The two revisions are the
-- ones the page read (0 when nothing was saved yet).
-- `groups`: [{"group", "kind": "code"|"offer", "id", "over"}], one per group
-- that gets something else than a new visitor.
create function public.save_offer_plan(t uuid, max_percent integer, limit_revision integer, max_cost numeric,
  never_discount text[], visitor text, visitor_id uuid, expected_revision integer, groups jsonb default '[]') returns integer
language plpgsql security definer set search_path = '' as $$
declare p public.offer_plans; now_percent integer; g jsonb;
begin
  perform private.require_offer_editor(t);
  select * into p from public.offer_plans o where o.tenant_id = t for update;
  if coalesce(p.revision, 0) <> coalesce(expected_revision, -1) then
    raise exception 'Offers changed' using errcode = 'PT409';
  end if;
  -- The biggest discount keeps its own command, revision and history.
  select b.max_discount_percent into now_percent from public.brand_offers b where b.tenant_id = t;
  if now_percent is null or now_percent is distinct from max_percent then
    perform public.set_max_discount(t, max_percent, limit_revision);
  end if;
  if visitor = 'code' then
    if not private.offer_code_ok(t, visitor_id) then
      raise exception 'That offer cannot be used' using errcode = '23514', detail = 'visitor_offer';
    end if;
  elsif visitor = 'offer' then
    if not private.shopper_offer_ok(t, visitor_id, save_offer_plan.max_cost) then
      raise exception 'That offer cannot be used' using errcode = '23514', detail = 'visitor_offer';
    end if;
  elsif visitor is distinct from 'none' then
    raise exception 'Choose what a new visitor gets' using errcode = '23514', detail = 'visitor_offer';
  end if;
  insert into public.offer_plans as o (tenant_id, max_cost, never_discount, new_visitor, new_visitor_code, new_visitor_offer, updated_by)
  values (t, save_offer_plan.max_cost, coalesce(save_offer_plan.never_discount, '{}'), visitor,
    case when visitor = 'code' then visitor_id end, case when visitor = 'offer' then visitor_id end, auth.uid())
  on conflict (tenant_id) do update set max_cost = excluded.max_cost, never_discount = excluded.never_discount,
    new_visitor = excluded.new_visitor, new_visitor_code = excluded.new_visitor_code,
    new_visitor_offer = excluded.new_visitor_offer, revision = o.revision + 1,
    updated_by = excluded.updated_by, updated_at = now();
  delete from public.offer_groups x where x.tenant_id = t;
  for g in select e from jsonb_array_elements(coalesce(groups, '[]')) e loop
    if not coalesce(case g->>'kind'
        when 'code' then private.offer_code_ok(t, (g->>'id')::uuid)
        when 'offer' then private.shopper_offer_ok(t, (g->>'id')::uuid, save_offer_plan.max_cost) end, false) then
      raise exception 'That offer cannot be used' using errcode = '23514', detail = 'group_offer';
    end if;
    insert into public.offer_groups (tenant_id, shopper_group, code_id, offer_id, over_amount)
    values (t, g->>'group', case when g->>'kind' = 'code' then (g->>'id')::uuid end,
      case when g->>'kind' = 'offer' then (g->>'id')::uuid end, (g->>'over')::numeric);
  end loop;
  return coalesce(p.revision, 0) + 1;
end $$;

revoke all on function public.add_shopper_offer(uuid, text, text, text, numeric), public.retire_shopper_offer(uuid),
  public.save_offer_plan(uuid, integer, integer, numeric, text[], text, uuid, integer, jsonb) from public, anon, service_role;
grant execute on function public.add_shopper_offer(uuid, text, text, text, numeric), public.retire_shopper_offer(uuid),
  public.save_offer_plan(uuid, integer, integer, numeric, text[], text, uuid, integer, jsonb) to authenticated;

-- What a popup may claim when it goes live: as before, a percent needs its
-- own active code within the owner's limits; now also an offer that is not
-- a percent, with exactly its saved words and code, within the cost limit.
create function private.popup_reward_ok(t uuid, r jsonb) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare cap integer;
begin
  if r is null or jsonb_typeof(r) <> 'object' then return false; end if;
  if r ? 'offerId' then
    return exists (
      select 1 from public.shopper_offers s
      where s.tenant_id = t and s.id::text = r->>'offerId'
        and s.label = r->>'label' and s.code is not distinct from (r->>'code')
        and r->>'percent' is null
        and private.shopper_offer_ok(t, s.id, (select o.max_cost from public.offer_plans o where o.tenant_id = t)));
  end if;
  cap := private.popup_discount_cap(t);
  return cap is not null and exists (
    select 1 from public.discount_codes d
    where d.tenant_id = t and d.id::text = r->>'codeId' and d.status = 'active'
      and (d.expires_at is null or d.expires_at > now())
      and d.code = r->>'code' and d.percent = (r->>'percent')::integer and d.percent <= cap);
end $$;
revoke all on function private.popup_reward_ok(uuid, jsonb) from public, anon, authenticated;

create function private.popup_document_ok(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(p) = 'object' and jsonb_typeof(p->'markup') = 'string' and jsonb_typeof(p->'styles') = 'string'
    and length(p->>'markup') <= 200000 and length(p->>'styles') <= 200000
    and position('<script' in lower(p->>'markup')) = 0 and position('<script' in lower(p->>'styles')) = 0
    and position('</style' in lower(p->>'styles')) = 0, false);
$$;
revoke all on function private.popup_document_ok(jsonb) from public, anon, authenticated;

create or replace function private.popup_payload_ok(t uuid, p jsonb) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare g record;
begin
  if not private.popup_document_ok(p)
    or jsonb_typeof(p->'display') is distinct from 'object' or jsonb_typeof(p->'origins') is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(p->'origins') not between 1 and 20 then return false; end if;
  if exists (select 1 from jsonb_array_elements_text(p->'origins') o where not private.popup_origin_ok(o)) then return false; end if;
  -- A claim needs a real, active offer within the owner's limits.
  if coalesce((p->>'claimsDiscount')::boolean, false) then
    if not private.popup_reward_ok(t, p->'reward') then return false; end if;
  elsif p->'reward' is not null and p->'reward' <> 'null'::jsonb then
    return false;
  end if;
  -- The same for what each group of shoppers sees instead.
  if p->'groups' is not null and p->'groups' <> 'null'::jsonb then
    if jsonb_typeof(p->'groups') <> 'object' then return false; end if;
    for g in select * from jsonb_each(p->'groups') loop
      if g.key not in ('leaving', 'big_cart', 'bought') or not private.popup_document_ok(g.value)
        or not private.popup_reward_ok(t, g.value->'reward') then
        return false;
      end if;
      if g.key = 'big_cart' and coalesce(jsonb_typeof(g.value->'over') <> 'number', true) then return false; end if;
    end loop;
  end if;
  return true;
end $$;
revoke all on function private.popup_payload_ok(uuid, jsonb) from public, anon, authenticated;

-- What each group is given, without how it looks: a test may change the
-- look, never this. How the code is delivered follows the popup itself.
create function private.popup_group_terms(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(g.key, jsonb_build_object('reward', g.value->'reward', 'over', g.value->'over')), '{}'::jsonb)
  from jsonb_each(case when jsonb_typeof(p->'groups') = 'object' then p->'groups' else '{}'::jsonb end) g;
$$;
revoke all on function private.popup_group_terms(jsonb) from public, anon, authenticated;

create or replace function private.popup_same_terms(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(a->'reward', 'null') = coalesce(b->'reward', 'null')
    and private.popup_group_terms(a) = private.popup_group_terms(b)
    and coalesce(a->'list', 'null') = coalesce(b->'list', 'null')
    and coalesce(a->'sms', 'null') = coalesce(b->'sms', 'null')
    and coalesce(a->'origins', 'null') = coalesce(b->'origins', 'null')
    and coalesce(a->'consentText', 'null') = coalesce(b->'consentText', 'null')
    and coalesce(a->'smsConsentText', 'null') = coalesce(b->'smsConsentText', 'null')
    and coalesce(a->'privacyUrl', 'null') = coalesce(b->'privacyUrl', 'null')
    and coalesce(a->'claimsDiscount', 'null') = coalesce(b->'claimsDiscount', 'null')
    and coalesce(a->'success', 'null') = coalesce(b->'success', 'null');
$$;

create or replace function private.popup_same_content_terms(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(a->'offer', 'null') = coalesce(b->'offer', 'null')
    and coalesce(a->'groups', '[]') = coalesce(b->'groups', '[]')
    and coalesce(a->'list', 'null') = coalesce(b->'list', 'null')
    and coalesce(a->'sms', 'null') = coalesce(b->'sms', 'null')
    and coalesce(a->'origins', 'null') = coalesce(b->'origins', 'null')
    and coalesce(a->'success', 'null') = coalesce(b->'success', 'null')
    and coalesce(a->'values'->'consentText', 'null') = coalesce(b->'values'->'consentText', 'null')
    and coalesce(a->'values'->'smsConsentText', 'null') = coalesce(b->'values'->'smsConsentText', 'null')
    and coalesce(a->'values'->'privacyUrl', 'null') = coalesce(b->'values'->'privacyUrl', 'null');
$$;

-- What this sign-up was promised (service only). Kept the first time and
-- never replaced, so the same email address always gets one offer: a second
-- sign-up is answered with the first one's.
create function public.keep_popup_signup_offer(signup uuid, offer jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare kept jsonb;
begin
  perform private.require_service();
  update public.popup_signups s set offer = keep_popup_signup_offer.offer
  where s.id = signup and s.offer is null and s.created_at > now() - interval '5 minutes';
  select s.offer into kept from public.popup_signups s where s.id = signup;
  return kept;
end $$;
revoke all on function public.keep_popup_signup_offer(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.keep_popup_signup_offer(uuid, jsonb) to service_role;

-- As before (20261227090000), now also with what the sign-up was promised.
create or replace function public.claim_popup_signups(max integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare found_rows jsonb;
begin
  perform private.require_service();
  with due as (
    select s.id from public.popup_signups s
    join public.tenants n on n.id = s.tenant_id and n.status = 'active'
    join public.workspace_connections c on c.tenant_id = s.tenant_id and c.provider = 'klaviyo'
      and c.status = 'connected' and c.mode = 'live'
    where s.state in ('received', 'held', 'failed') and s.list_id is not null
      and s.created_at > now() - interval '14 days'
      and s.state_detail not like 'Not sent: Klaviyo refused%'
      and s.updated_at < now() - least(interval '6 hours', interval '5 minutes' * power(2, least(s.attempts, 8)))
    order by s.created_at
    limit least(greatest(coalesce(max, 50), 1), 200)
    for update of s skip locked
  ), taken as (
    update public.popup_signups s set updated_at = now() from due where s.id = due.id
    returning s.id, s.tenant_id, s.popup_id, s.email, s.phone, s.sms_consent, s.list_id, s.answers, s.offer, s.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'tenantId', t.tenant_id, 'popupId', t.popup_id,
    'email', t.email, 'phone', t.phone, 'smsConsent', t.sms_consent, 'listId', t.list_id, 'answers', t.answers, 'offer', t.offer)
    order by t.created_at), '[]'::jsonb) into found_rows from taken t;
  return found_rows;
end $$;
