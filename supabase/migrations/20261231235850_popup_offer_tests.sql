-- POP-OFFER-TEST-001 (30 Dec 2026): the owner tests one offer against
-- another in a live popup. It is one more kind of test in `popup_tests`
-- (area 'offer'): the same split, counting and fair rules, with three
-- differences. Only the owner or an admin starts it, both offers are ones
-- the store may give now, and a result never changes the popup: he chooses.

alter table public.popup_tests drop constraint popup_tests_area_check;
alter table public.popup_tests add constraint popup_tests_area_check
  check (area in ('headline', 'photo', 'button', 'timing', 'teaser', 'offer'));
alter table public.popup_tests
  -- What each side is given: {"a": {"reward", "label", "showCode"}, "b": {…}}. Offer tests only.
  add column offers jsonb,
  add column started_by uuid references public.profiles(id) on delete set null,
  -- Orders of the people who signed up, by side, from Klaviyo:
  -- {"a": {"people", "orders", "value"}, "b": {…}, "currency"}. Null: not read yet.
  add column orders jsonb check (orders is null or (jsonb_typeof(orders) = 'object' and octet_length(orders::text) <= 2000)),
  add column orders_read_at timestamptz,
  -- When the orders were last asked for, so a failing read is not repeated at once.
  add column orders_tried_at timestamptz,
  add constraint popup_tests_offers_check check (
    (area = 'offer') = (offers is not null)
    and (offers is null or (jsonb_typeof(offers->'a') = 'object' and jsonb_typeof(offers->'b') = 'object' and octet_length(offers::text) <= 4000)));

-- Which side of an offer test a counted sign-up was on; kept after the
-- test's visitor events are deleted, to follow its orders.
alter table public.popup_signups
  add column offer_test uuid references public.popup_tests(id) on delete set null,
  add column offer_test_arm text check (offer_test_arm in ('a', 'b'));
create index popup_signups_offer_test on public.popup_signups(offer_test) where offer_test is not null;

create function private.popup_signup_offer_side() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.popup_signups s set offer_test = new.test_id, offer_test_arm = new.arm
  where s.id = new.signup_id and s.tenant_id = new.tenant_id
    and exists (select 1 from public.popup_tests t where t.id = new.test_id and t.area = 'offer');
  return null;
end $$;
revoke all on function private.popup_signup_offer_side() from public, anon, authenticated;
create trigger popup_signup_offer_side after insert on public.popup_test_events
  for each row when (new.kind = 'signup') execute function private.popup_signup_offer_side();

-- As 20261215120000. An offer test is shown only while the store may still
-- give its second offer; `offer` tells the embed to leave out visitors who
-- already saw this popup's offer.
create or replace function private.popup_running_test(popup uuid, revision integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'challenger', t.challenger, 'offer', t.area = 'offer')
  from public.popup_tests t
  where t.popup_id = popup and t.status = 'running' and t.base_revision = revision
    and (t.area <> 'offer' or private.popup_reward_ok(t.tenant_id, t.offers->'b'->'reward'))
  limit 1;
$$;

-- What a visitor on this side was shown (service only): also for two days
-- after the test, so a page left open still gives the offer it promised. A
-- code goes on screen when either the side or the popup now shows it there.
-- `gone`: the store may not give the second offer any more.
create function public.popup_offer_test_promise(public_id text, test uuid, arm text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare found_offer jsonb;
begin
  perform private.require_service();
  if arm not in ('a', 'b') then return null; end if;
  select case when arm = 'b' and not coalesce(private.popup_reward_ok(x.tenant_id, x.offers->'b'->'reward'), false)
      then '{"gone": true}'::jsonb
    else jsonb_build_object('reward', x.offers->arm->'reward',
      'showCode', coalesce((x.offers->arm->>'showCode')::boolean, true)
        or coalesce((p.published_payload->'success'->>'showCode')::boolean, true)) end
    into found_offer
  from public.popup_tests x join public.brand_popups p on p.id = x.popup_id and p.tenant_id = x.tenant_id
  where x.id = test and p.public_id = popup_offer_test_promise.public_id and x.area = 'offer'
    and (x.status = 'running' or x.ended_at > now() - interval '2 days');
  return found_offer;
end $$;

-- Starts an offer test (owner or admin). The popup must be live exactly as
-- saved; the first offer is the live one, the second one the store may give
-- now. A test GROS runs by itself makes room for the owner's, and so does
-- one of a version that is no longer live.
create function public.start_popup_offer_test(t uuid, popup uuid, base_revision integer, summary text, challenger jsonb, offers jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; new_id uuid; v record;
begin
  perform private.require_popup_editor(t);
  select * into p from public.brand_popups b where b.tenant_id = t and b.id = popup for update;
  if not found then raise exception 'Popup not found' using errcode = 'P0002'; end if;
  if p.status <> 'published' or p.published_revision is distinct from start_popup_offer_test.base_revision
    or p.revision <> p.published_revision then
    raise exception 'This popup changed' using errcode = 'PT409', detail = 'changed';
  end if;
  if exists (select 1 from public.popup_tests x where x.popup_id = p.id and x.status = 'running' and x.area = 'offer'
    and x.base_revision = p.published_revision) then
    raise exception 'An offer test is already running' using errcode = 'PT409', detail = 'running';
  end if;
  if not private.popup_document_ok(challenger) or challenger->'display' is distinct from p.published_payload->'display' then
    raise exception 'Invalid challenger' using errcode = '23514';
  end if;
  if challenger - array['markup', 'styles', 'display', 'teaserLabel', 'primary', 'onPrimary', 'versions'] <> '{}'::jsonb then
    raise exception 'Invalid challenger' using errcode = '23514';
  end if;
  if challenger->'versions' is not null then
    if jsonb_typeof(challenger->'versions') <> 'object' then raise exception 'Invalid challenger' using errcode = '23514'; end if;
    for v in select * from jsonb_each(challenger->'versions') loop
      if v.key not in ('returning', 'bought', 'leaving') or not private.popup_document_ok(v.value)
        or v.value - array['markup', 'styles'] <> '{}'::jsonb then
        raise exception 'Invalid challenger' using errcode = '23514';
      end if;
    end loop;
  end if;
  if coalesce(offers->'a'->'reward', 'null') <> coalesce(p.published_payload->'reward', 'null') then
    raise exception 'The first offer is not the live one' using errcode = 'PT409', detail = 'changed';
  end if;
  if not coalesce(private.popup_reward_ok(t, offers->'b'->'reward'), false) or offers->'b'->'reward' = offers->'a'->'reward' then
    raise exception 'That offer cannot be used' using errcode = '23514', detail = 'offer';
  end if;
  perform private.stop_running_popup_test(p.id, 'You started a new test of two offers.');
  insert into public.popup_tests(tenant_id, popup_id, area, base_revision, change, summary, challenger, offers, started_by)
  values (t, p.id, 'offer', p.published_revision, jsonb_build_object('offer', offers->'b'->>'label'), left(summary, 300), challenger, offers, auth.uid())
  returning popup_tests.id into new_id;
  return new_id;
end $$;

-- The owner or an admin stops it; everyone gets the live offer again.
create function public.stop_popup_offer_test(t uuid, popup uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_popup_editor(t);
  perform 1 from public.brand_popups b where b.tenant_id = t and b.id = popup for update;
  if not found then raise exception 'Popup not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.popup_tests x where x.tenant_id = t and x.popup_id = popup and x.status = 'running' and x.area = 'offer') then
    return false;
  end if;
  perform private.stop_running_popup_test(popup, 'You stopped this test.');
  return true;
end $$;

-- Ends an offer test with its answer (service only, the scheduled run).
-- `won` means the second offer did better. Nothing is published here.
create function public.finish_popup_offer_test(test uuid, status text, probability numeric, lift numeric, reason text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare x public.popup_tests; tenant uuid; c jsonb;
begin
  perform private.require_service();
  if status not in ('won', 'lost', 'stopped') then raise exception 'Invalid status' using errcode = '22023'; end if;
  select tenant_id into tenant from public.popup_tests where id = test;
  if not found then return false; end if;
  perform 1 from public.tenants where id = tenant for update;
  select * into x from public.popup_tests where id = test for update;
  if x.status <> 'running' or x.area <> 'offer' then return false; end if;
  c := private.popup_test_tally(x.id);
  update public.popup_tests set status = finish_popup_offer_test.status, ended_at = now(),
    views_a = (c->>'viewsA')::integer, signups_a = (c->>'signupsA')::integer,
    views_b = (c->>'viewsB')::integer, signups_b = (c->>'signupsB')::integer,
    probability = finish_popup_offer_test.probability, lift = finish_popup_offer_test.lift,
    reason = left(coalesce(finish_popup_offer_test.reason, ''), 300)
  where id = x.id;
  delete from public.popup_test_events e where e.test_id = x.id;
  return true;
end $$;

-- The offer tests whose orders are due (service only): running, or ended in
-- the last 14 days; each at most every six hours. Claimed as it is read.
create function public.claim_popup_offer_orders(max integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare found_rows jsonb;
begin
  perform private.require_service();
  with due as (
    select x.id from public.popup_tests x
    join public.tenants n on n.id = x.tenant_id and n.status = 'active'
    where x.area = 'offer' and (x.status = 'running' or x.ended_at > now() - interval '14 days')
      and (x.orders_tried_at is null or x.orders_tried_at < now() - interval '6 hours')
      and exists (select 1 from public.popup_signups s where s.offer_test = x.id)
    order by x.orders_tried_at nulls first
    limit least(greatest(coalesce(max, 3), 1), 20)
    for update of x skip locked
  ), taken as (
    update public.popup_tests x set orders_tried_at = now() from due where x.id = due.id
    returning x.id, x.tenant_id, x.started_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'tenant', k.tenant_id, 'startedAt', k.started_at,
    'people', (select coalesce(jsonb_agg(jsonb_build_object('email', s.email, 'arm', s.offer_test_arm, 'at', s.created_at)), '[]'::jsonb)
      from (select * from public.popup_signups z where z.offer_test = k.id order by z.created_at limit 5000) s))), '[]'::jsonb)
  into found_rows from taken k;
  return found_rows;
end $$;

create function public.save_popup_offer_orders(test uuid, orders jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  update public.popup_tests x set orders = save_popup_offer_orders.orders, orders_read_at = now()
  where x.id = test and x.area = 'offer';
end $$;

-- As 20261215120000, with an offer test's two offers and orders. Its lift is
-- not part of "since launch": the popup did not change by itself.
create or replace function public.brand_popup_tests(t uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode = '42501'; end if;
  return (select coalesce(jsonb_object_agg(p.id, jsonb_build_object(
    'running', (select jsonb_build_object('id', r.id, 'area', r.area, 'summary', r.summary, 'startedAt', r.started_at,
        'viewsA', (c.n->>'viewsA')::integer, 'signupsA', (c.n->>'signupsA')::integer,
        'viewsB', (c.n->>'viewsB')::integer, 'signupsB', (c.n->>'signupsB')::integer,
        'offers', r.offers, 'orders', r.orders)
      from public.popup_tests r cross join lateral (select private.popup_test_tally(r.id) as n) c
      where r.popup_id = p.id and r.status = 'running' limit 1),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'area', h.area, 'status', h.status, 'summary', h.summary,
        'lift', h.lift, 'probability', h.probability, 'reason', h.reason, 'startedAt', h.started_at, 'endedAt', h.ended_at,
        'viewsA', h.views_a, 'signupsA', h.signups_a, 'viewsB', h.views_b, 'signupsB', h.signups_b,
        'offers', h.offers, 'orders', h.orders) order by h.ended_at desc), '[]'::jsonb)
      from (select * from public.popup_tests h2 where h2.popup_id = p.id and h2.status <> 'running'
            order by h2.ended_at desc limit 10) h),
    'lifts', (select coalesce(jsonb_agg(w.lift), '[]'::jsonb) from public.popup_tests w
      where w.popup_id = p.id and w.status = 'won' and w.area <> 'offer' and w.lift is not null)
  )), '{}'::jsonb) from public.brand_popups p where p.tenant_id = t and p.status <> 'archived');
end $$;

revoke all on function public.popup_offer_test_promise(text, uuid, text),
  public.start_popup_offer_test(uuid, uuid, integer, text, jsonb, jsonb), public.stop_popup_offer_test(uuid, uuid),
  public.finish_popup_offer_test(uuid, text, numeric, numeric, text),
  public.claim_popup_offer_orders(integer), public.save_popup_offer_orders(uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.start_popup_offer_test(uuid, uuid, integer, text, jsonb, jsonb),
  public.stop_popup_offer_test(uuid, uuid) to authenticated;
grant execute on function public.popup_offer_test_promise(text, uuid, text),
  public.finish_popup_offer_test(uuid, text, numeric, numeric, text),
  public.claim_popup_offer_orders(integer), public.save_popup_offer_orders(uuid, jsonb) to service_role;
