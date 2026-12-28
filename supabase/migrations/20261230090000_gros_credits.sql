-- GROS-CREDITS-001 (owner decision D28, 27 Dec 2026): GROS credits.
--
-- * Every store gets free credits each cycle with its plan ($30 on the
--   starting plan, which costs $50). What is left ends with the cycle.
-- * A store that runs out buys more. Bought credits (and credits GROS adds
--   by hand) wait in the store's wallet and never expire.
-- * Free credits are spent first, then bought ones.
-- * $1 of real AI costs a store $2 of credits (`credit_settings`, a super
--   admin changes it). A call keeps the rate it started with.
-- * From here on `package_cycles` and `packages` count CREDITS
--   (allocation, daily limit, used, reserved). `usage_reservations`
--   estimate and actual stay the REAL AI cost, so cost reports are
--   unchanged; what the store paid is in its two new `credit_` columns.
-- * The daily limit guards free credits only: it does not hold back a
--   store with bought credits.
-- * A store whose plan ended (cancelled, or its trial is over) cannot make
--   emails, so it is not sold credits either.
-- * A call whose bill was never confirmed stops holding credits after an
--   hour: GROS carries that cost, not the store. Its reservation stays
--   open, so design limits and cost reports still count it.
-- * Work still running at the end of a cycle settles on its own cycle, so
--   it no longer blocks the next one.
-- * Every balance change locks the store (tenant) first.
-- * The number is chosen at merge time (D24).

-- No AI call starts or settles while the numbers change over: each one
-- locks its store first. (In a DO block, as LOCK needs one.)
do $$ begin lock table public.tenants in exclusive mode; end $$;

-- 1. The rate, the wallets, the purchases and every credit added.

create table public.credit_settings (
  id boolean primary key default true check (id),
  markup_percent integer not null default 200 check (markup_percent between 100 and 1000),
  revision integer not null default 1,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.credit_settings default values;

create table public.credit_wallets (
  tenant_id uuid primary key references public.tenants(id),
  -- What is left of bought and added credits, held ones included.
  balance_micro bigint not null default 0 check (balance_micro >= 0),
  reserved_micro bigint not null default 0 check (reserved_micro >= 0),
  updated_at timestamptz not null default now(),
  check (reserved_micro <= balance_micro)
);

create table public.credit_purchases (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  requested_by uuid not null references public.profiles(id),
  amount_minor integer not null check (amount_minor between 500 and 100000),
  currency text not null default 'USD' check (currency = 'USD'),
  provider text not null check (provider in ('stripe', 'fake')),
  livemode boolean not null,
  state text not null default 'pending' check (state in ('pending', 'paid')),
  session_id text unique check (char_length(session_id) between 1 and 300),
  payment_id text check (char_length(payment_id) between 1 and 300),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check ((state = 'paid') = (paid_at is not null)),
  check (state = 'pending' or session_id is not null)
);
create index credit_purchases_tenant on public.credit_purchases (tenant_id, created_at desc);

create table public.credit_entries (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id),
  kind text not null check (kind in ('purchase', 'gift', 'removed')),
  amount_micro bigint not null check (amount_micro <> 0 and (kind = 'removed') = (amount_micro < 0)),
  balance_after_micro bigint not null check (balance_after_micro >= 0),
  -- One entry per purchase: a payment told twice is credited once.
  purchase_id uuid unique references public.credit_purchases(id),
  note text check (char_length(note) <= 300),
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'purchase') = (purchase_id is not null))
);
create index credit_entries_tenant on public.credit_entries (tenant_id, id desc);

-- Read and written only by the functions below.
do $$
declare tab text;
begin
  foreach tab in array array['credit_settings', 'credit_wallets', 'credit_purchases', 'credit_entries'] loop
    execute format('alter table public.%I enable row level security', tab);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', tab);
    if current_setting('server_version_num')::integer >= 170000 then
      execute format('revoke maintain on public.%I from public, anon, authenticated, service_role', tab);
    end if;
  end loop;
end $$;

-- 2. What each AI call costs the store: held while it runs, charged after.

alter table public.usage_reservations
  add column credit_percent integer not null default 100 check (credit_percent between 100 and 1000),
  add column credit_free_micro bigint not null default 0 check (credit_free_micro >= 0),
  add column credit_bought_micro bigint not null default 0 check (credit_bought_micro >= 0);
create index usage_reservations_held on public.usage_reservations (tenant_id, created_at)
  where state = 'reserved';

-- Today's numbers are real AI cost. At the rate of 2 they double, so every
-- store keeps exactly the AI it has left this cycle.
update public.usage_reservations set
  credit_percent = 200,
  credit_free_micro = 2 * case state when 'reserved' then estimate_micro when 'reconciled' then coalesce(actual_micro, 0) else 0 end;
update public.package_cycles set allocation_micro = allocation_micro * 2, daily_micro = daily_micro * 2,
  used_micro = used_micro * 2, reserved_micro = reserved_micro * 2;
update public.packages set allocation_micro = least(allocation_micro * 2, 1000000000),
  daily_micro = least(daily_micro * 2, 1000000000), revision = revision + 1, updated_at = now()
  where not is_default;
-- The starting plan: $50 a cycle with $30 of credits. Stores on it move to
-- these numbers at their next cycle. Its daily limit lets one full design
-- (up to $3 of real AI, $6 of credits) fit in a day.
update public.packages set price_minor = 5000, allocation_micro = 30000000,
  daily_micro = least(30000000, greatest(daily_micro * 2, 10000000)), revision = revision + 1, updated_at = now()
  where is_default;
update public.packages p set name = 'Starter'
  where p.is_default and p.name = 'Synthetic fixture starter'
    and not exists (select 1 from public.packages o where lower(o.name) = 'starter');
update public.package_cycles set snapshot = jsonb_set(snapshot, '{name}', '"Starter"')
  where state = 'active' and snapshot->>'name' = 'Synthetic fixture starter';

-- 3. Balances.

-- Free credits come with a plan that runs: not a cancelled one, nor a
-- trial that ended. Bought credits stay the store's own either way.
create function private.free_credits_open(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.store_billing b where b.tenant_id = t
    and (b.status = 'cancelled' or (b.status = 'trial' and b.trial_ends_at <= now())));
$$;

-- The store's credits right now, without changing anything. An ended (or
-- never started) cycle reads as the fresh one the next AI call opens.
create function private.credit_state(t uuid) returns table (
  plan text, cycle_id uuid, ends_at timestamptz, included bigint, free_left bigint, bought_left bigint,
  daily_limit bigint, daily_used bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.package_cycles;
  p public.packages;
  stale_free bigint;
  stale_bought bigint;
begin
  select * into c from public.package_cycles k where k.tenant_id = t and k.state = 'active';
  select coalesce(sum(u.credit_free_micro) filter (where u.cycle_id = c.id), 0), coalesce(sum(u.credit_bought_micro), 0)
    into stale_free, stale_bought from public.usage_reservations u
    where u.tenant_id = t and u.state = 'reserved' and u.operation_id like 'ai:%' and u.created_at < now() - interval '1 hour';
  if c.id is not null and c.ends_at > now() then
    plan := c.snapshot->>'name'; cycle_id := c.id; ends_at := c.ends_at;
    included := c.allocation_micro; daily_limit := c.daily_micro;
    free_left := greatest(0, c.allocation_micro - c.used_micro - c.reserved_micro + stale_free);
    select coalesce(sum(u.credit_free_micro + u.credit_bought_micro), 0) into daily_used from public.usage_reservations u
      where u.cycle_id = c.id and u.local_date = (now() at time zone (select x.timezone from public.tenants x where x.id = t))::date
        and u.state <> 'released'
        and not (u.state = 'reserved' and u.operation_id like 'ai:%' and u.created_at < now() - interval '1 hour');
  else
    select * into p from public.packages k where k.id = c.package_id;
    if p.id is null then select * into p from public.packages k where k.is_default; end if;
    plan := p.name; included := coalesce(p.allocation_micro, 0); free_left := included;
    daily_limit := coalesce(p.daily_micro, 0); daily_used := 0;
  end if;
  if not private.free_credits_open(t) then included := 0; free_left := 0; end if;
  bought_left := coalesce((select w.balance_micro - w.reserved_micro from public.credit_wallets w where w.tenant_id = t), 0) + stale_bought;
  return next;
end $$;

-- Why the store cannot start new AI work: `empty` (under $1 left, less
-- than one email needs), `daily` (today's limit on free credits), or null.
create function private.credit_stop(t uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare s record;
begin
  select * into s from private.credit_state(t);
  if s.free_left + s.bought_left < 1000000 then return 'empty'; end if;
  if s.bought_left <= 0 and s.daily_limit - s.daily_used < least(1000000, s.daily_limit / 2) then return 'daily'; end if;
  return null;
end $$;

-- One notice per event for the people who can act on credits: the owner
-- and managers. A notice that fails never stops the AI call or payment.
create function private.post_credit_notice(t uuid, event text, entity uuid, words text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notification_events (tenant_id, event_key, item_key) values (t, event, event) on conflict do nothing;
  if not found then return; end if;
  insert into public.notifications (tenant_id, recipient_id, kind, entity_id, message, event_key, href, updated_at)
    select t, m.profile_id, 'credits', entity, words, event, '/settings/credits', now()
    from public.tenant_memberships m join public.profiles p on p.id = m.profile_id
    where m.tenant_id = t and m.status = 'active' and p.status = 'active' and m.role in ('owner', 'admin')
    on conflict (recipient_id, event_key) where event_key is not null do nothing;
exception when others then
  raise warning 'Credit notice not recorded (%)', sqlstate;
end $$;

-- Real AI work, as its operation names it; anything else is sample work.
create function private.is_live_ai(operation text) returns boolean
language sql immutable set search_path = '' as $$
  select operation like 'ai:%' or operation like 'email-rewrite:%'
$$;

-- Gives back what unconfirmed calls still hold after an hour (a call lasts
-- minutes). The caller holds the store's lock.
create function private.release_stale_credit_holds(t uuid, older_than interval default interval '1 hour') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.usage_reservations;
begin
  for r in select * from public.usage_reservations u where u.tenant_id = t and u.state = 'reserved'
      and u.operation_id like 'ai:%' and u.created_at < now() - older_than
      and u.credit_free_micro + u.credit_bought_micro > 0 order by u.created_at for update loop
    update public.package_cycles k set reserved_micro = k.reserved_micro - r.credit_free_micro where k.id = r.cycle_id;
    update public.credit_wallets w set reserved_micro = w.reserved_micro - r.credit_bought_micro, updated_at = now()
      where w.tenant_id = t and r.credit_bought_micro > 0;
    update public.usage_reservations u set credit_free_micro = 0, credit_bought_micro = 0 where u.id = r.id;
  end loop;
end $$;

-- A cycle renews on the store's own plan (its newest revision), else on
-- the default plan. Work still running settles on the cycle it started in.
create or replace function private.ensure_package_cycle(t uuid) returns public.package_cycles
language plpgsql security definer set search_path = '' as $$
declare p public.packages; c public.package_cycles;
begin
  perform 1 from public.tenants where id = t for update;
  select * into c from public.package_cycles where tenant_id = t and state = 'active' for update;
  if c.id is not null and c.ends_at > now() then return c; end if;
  update public.package_cycles set state = 'closed' where tenant_id = t and state = 'active';
  if c.id is not null then
    select * into p from public.packages where id = c.package_id;
  end if;
  if p.id is null then
    select * into p from public.packages where is_default;
  end if;
  if p.id is null then raise exception 'Active package required' using errcode = '23514'; end if;
  insert into public.package_cycles(tenant_id, package_id, snapshot, allocation_micro, daily_micro, ends_at)
    values (t, p.id, to_jsonb(p), p.allocation_micro, p.daily_micro, now() + make_interval(days => p.cycle_days))
    returning * into c;
  return c;
end $$;

-- 4. Holding and charging.

create or replace function private.reserve_budget(t uuid, operation text, feature text, estimate bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c public.package_cycles;
  r public.usage_reservations;
  d date;
  daily bigint;
  alert text;
  -- Real AI work. Sample (fixture) work costs its face value and never
  -- touches bought credits.
  live boolean;
  percent integer := 100;
  charge bigint;
  free_left bigint;
  bought_left bigint := 0;
  from_free bigint;
begin
  if operation is null or length(operation) not between 1 and 200 or feature is null
     or feature not in ('copy','design','assets','playbook','calendar','gros','learning')
     or estimate is null or estimate < 1 or estimate > 1000000000 then
    raise exception 'Invalid usage request' using errcode = '23514';
  end if;
  live := private.is_live_ai(operation);
  c := private.ensure_package_cycle(t);
  perform private.release_stale_credit_holds(t);
  select * into c from public.package_cycles k where k.id = c.id;
  d := (now() at time zone (select timezone from public.tenants where id = t))::date;
  select * into r from public.usage_reservations where tenant_id = t and operation_id = operation for update;
  if r.id is not null then
    if r.feature <> feature or r.estimate_micro <> estimate then
      raise exception 'Usage operation identity changed' using errcode = 'PT409';
    end if;
    if r.state in ('reserved', 'reconciled') then return r.id; end if;
  end if;
  if live then
    select s.markup_percent into percent from public.credit_settings s where s.id;
    select w.balance_micro - w.reserved_micro into bought_left from public.credit_wallets w where w.tenant_id = t for update;
    bought_left := coalesce(bought_left, 0);
  end if;
  charge := ceil(estimate::numeric * percent / 100);
  free_left := case when private.free_credits_open(t) then greatest(0, c.allocation_micro - c.used_micro - c.reserved_micro) else 0 end;
  select coalesce(sum(u.credit_free_micro + u.credit_bought_micro), 0) into daily from public.usage_reservations u
    where u.cycle_id = c.id and u.local_date = d and u.state <> 'released';
  if charge > free_left + bought_left or (bought_left <= 0 and daily + charge > c.daily_micro) then
    raise exception '%', case when live then 'AI usage allowance reached; no AI request was sent'
      else 'Fixture AI budget exhausted; approved delivery remains available' end using errcode = '23514';
  end if;
  from_free := least(charge, free_left);
  insert into public.usage_reservations(tenant_id, cycle_id, operation_id, feature, estimate_micro, local_date,
      credit_percent, credit_free_micro, credit_bought_micro)
    values (t, c.id, operation, feature, estimate, d, percent, from_free, charge - from_free)
    on conflict (tenant_id, operation_id) do update set cycle_id = excluded.cycle_id, state = 'reserved', actual_micro = null,
      local_date = excluded.local_date, expires_at = now() + interval '10 minutes', credit_percent = excluded.credit_percent,
      credit_free_micro = excluded.credit_free_micro, credit_bought_micro = excluded.credit_bought_micro
    returning * into r;
  update public.package_cycles set reserved_micro = reserved_micro + from_free where id = c.id;
  if charge > from_free then
    update public.credit_wallets w set reserved_micro = w.reserved_micro + charge - from_free, updated_at = now() where w.tenant_id = t;
  end if;
  foreach alert in array array[
    case when c.used_micro + c.reserved_micro + from_free >= c.allocation_micro * 0.8 then 'cycle' end,
    case when daily + charge >= c.daily_micro * 0.8 then 'day:' || d end] loop
    if alert is null then continue; end if;
    insert into public.budget_alerts(cycle_id, tenant_id, window_key) values (c.id, t, alert) on conflict do nothing;
    if not found then continue; end if;
    if not live then
      perform private.notify_owners(t, 'budget_soft_alert', c.id,
        'Synthetic fixture usage reached 80% of ' || alert || ' allowance. No paid provider was called.');
    elsif alert = 'cycle' then
      perform private.post_credit_notice(t, 'credits_low:' || c.id, c.id, case when bought_left > 0
        then 'You used 80% of this month’s free GROS credits. After that, GROS uses the credits you bought.'
        else 'You used 80% of this month’s free GROS credits. Open Credits to get more.' end);
    end if;
  end loop;
  return r.id;
end $$;

-- A provider can bill more than the estimate. The store covers it from
-- what it has left; anything past that is GROS's cost. A call that no
-- longer holds credits (given back after an hour) takes no more of them.
create function private.cover_overrun(t uuid, reservation uuid, actual bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.usage_reservations;
  need bigint;
  from_free bigint;
  from_bought bigint;
begin
  perform 1 from public.tenants where id = t for update;
  select * into r from public.usage_reservations u where u.id = reservation and u.tenant_id = t for update;
  if r.id is null or r.state <> 'reserved' or actual <= r.estimate_micro then return; end if;
  need := case when r.credit_free_micro + r.credit_bought_micro = 0 then 0
    else greatest(0, ceil(actual::numeric * r.credit_percent / 100) - r.credit_free_micro - r.credit_bought_micro) end;
  select least(need, case when private.free_credits_open(t) then greatest(0, k.allocation_micro - k.used_micro - k.reserved_micro) else 0 end) into from_free
    from public.package_cycles k where k.id = r.cycle_id;
  from_bought := least(need - from_free, coalesce((select w.balance_micro - w.reserved_micro from public.credit_wallets w
    where w.tenant_id = t and private.is_live_ai(r.operation_id)), 0));
  update public.package_cycles k set reserved_micro = k.reserved_micro + from_free where k.id = r.cycle_id;
  update public.credit_wallets w set reserved_micro = w.reserved_micro + from_bought, updated_at = now()
    where w.tenant_id = t and from_bought > 0;
  update public.usage_reservations u set estimate_micro = actual, credit_free_micro = u.credit_free_micro + from_free,
    credit_bought_micro = u.credit_bought_micro + from_bought where u.id = r.id;
end $$;

create or replace function private.reconcile_budget(t uuid, reservation uuid, actual bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.usage_reservations;
  charge bigint;
  from_free bigint;
  from_bought bigint;
  s record;
begin
  perform 1 from public.tenants where id = t for update;
  select * into r from public.usage_reservations where id = reservation and tenant_id = t for update;
  if r.id is null or actual is null or actual < 0 or actual > r.estimate_micro then
    raise exception 'Actual fixture usage must fit reservation' using errcode = '23514';
  end if;
  if r.state = 'reconciled' and r.actual_micro = actual then return; end if;
  if r.state <> 'reserved' then raise exception 'Usage reservation already closed' using errcode = 'PT409'; end if;
  charge := ceil(actual::numeric * r.credit_percent / 100);
  -- Free credits that other calls gave back meanwhile are used before
  -- bought ones. Never more than was held of bought credits.
  select least(charge, r.credit_free_micro + case when private.free_credits_open(t)
      then greatest(0, k.allocation_micro - k.used_micro - k.reserved_micro) else 0 end) into from_free
    from public.package_cycles k where k.id = r.cycle_id;
  from_bought := least(charge - from_free, r.credit_bought_micro);
  update public.package_cycles set reserved_micro = reserved_micro - r.credit_free_micro, used_micro = used_micro + from_free
    where id = r.cycle_id;
  if r.credit_bought_micro > 0 then
    update public.credit_wallets w set reserved_micro = w.reserved_micro - r.credit_bought_micro,
      balance_micro = w.balance_micro - from_bought, updated_at = now() where w.tenant_id = t;
  end if;
  update public.usage_reservations set state = case when actual = 0 then 'released' else 'reconciled' end, actual_micro = actual,
    credit_free_micro = from_free, credit_bought_micro = from_bought where id = r.id;
  if charge > 0 and private.is_live_ai(r.operation_id) then
    select * into s from private.credit_state(t);
    if s.free_left + s.bought_left < 1000000 then
      -- Once per cycle, and again when credits added since run out too.
      perform private.post_credit_notice(t, 'credits_empty:' || md5(r.cycle_id::text || ':' ||
        (select count(*) from public.credit_entries e where e.tenant_id = t))::uuid, r.cycle_id,
        'You are out of GROS credits. Open Credits to get more. Emails already scheduled still go out.');
    end if;
  end if;
end $$;

-- The sweep closes calls whose bill never came. Their full estimate is
-- recorded as real cost; the store is not charged for a guess.
create or replace function public.settle_stale_ai_usage(t uuid, older_than interval default interval '1 hour') returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not (coalesce(auth.role(), '') = 'service_role' or private.is_operator()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if older_than is null or older_than < interval '10 minutes' then
    raise exception 'Stale window too short' using errcode = '23514';
  end if;
  perform 1 from public.tenants where id = t for update;
  perform private.release_stale_credit_holds(t, older_than);
  update public.usage_reservations u set state = 'reconciled', actual_micro = u.estimate_micro
    where u.tenant_id = t and u.state = 'reserved' and u.operation_id like 'ai:%' and u.created_at < now() - older_than;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function private.settle_email_dispatch(d private.email_dispatches, actual bigint, unknown boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare spent bigint := greatest(coalesce(actual, 0), 0);
begin
  if spent > d.estimate_micro then
    perform private.cover_overrun(d.tenant_id, d.reservation_id, spent);
    update public.email_generations set diagnostic = 'actual cost exceeded reservation', updated_at = now() where id = d.generation_id;
  end if;
  perform private.reconcile_budget(d.tenant_id, d.reservation_id, spent);
  update private.email_dispatches set state = case when unknown then 'unknown' else 'settled' end, actual_micro = spent, settled_at = now()
    where generation_id = d.generation_id and attempt = d.attempt;
end $$;

create or replace function public.settle_ai_usage_report(t uuid, reservation uuid, actual bigint, report jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  if actual is null or actual < 0 or actual > 1000000000 then
    raise exception 'Invalid actual AI usage' using errcode = '23514';
  end if;
  if not exists (select 1 from public.usage_reservations u where u.id = reservation and u.tenant_id = t and u.operation_id like 'ai:%') then
    raise exception 'Live AI reservation required' using errcode = '42501';
  end if;
  perform private.cover_overrun(t, reservation, actual);
  perform public.settle_ai_usage(t, reservation, actual);
  perform private.save_ai_accounting('store', reservation, report);
end $$;

create or replace function public.settle_reference_design_usage(t uuid, design uuid, reservation uuid, actual bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare build_key uuid;
begin
  perform private.require_service();
  if actual is null or actual < 0 or actual > 1000000000 then
    raise exception 'Invalid actual AI usage' using errcode = '23514';
  end if;
  perform 1 from public.tenants where id = t for update;
  select b.push_key into build_key from public.email_builds b where b.tenant_id = t and b.id = design;
  perform pg_advisory_xact_lock(hashtextextended('reference-design:' || t::text || ':' || coalesce(build_key, design)::text, 0));
  if not exists (select 1 from private.reference_design_usage d
    where d.tenant_id = t and d.design_id = design and d.reservation_id = reservation) then
    raise exception 'Reservation does not belong to this design' using errcode = '42501';
  end if;
  -- An overrun is recorded in full: it uses up the design's own limit.
  perform private.cover_overrun(t, reservation, actual);
  perform public.settle_ai_usage(t, reservation, actual);
end $$;

-- 5. The store's Credits page (owner and managers).

create function public.credit_summary(t uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s record;
begin
  if not private.is_active_member(t, array['owner', 'admin']::public.tenant_role[]) then
    raise exception 'Credits reader required' using errcode = '42501';
  end if;
  select * into s from private.credit_state(t);
  return jsonb_build_object('plan', s.plan, 'endsAt', s.ends_at, 'includedMicro', s.included, 'freeLeftMicro', s.free_left,
    'boughtLeftMicro', s.bought_left, 'dailyLimitMicro', s.daily_limit,
    'stop', private.credit_stop(t), 'planOpen', private.free_credits_open(t),
    'usedMicro', (select coalesce(sum(u.credit_free_micro + u.credit_bought_micro), 0)::bigint from public.usage_reservations u
      where u.tenant_id = t and u.cycle_id = s.cycle_id and u.state = 'reconciled'),
    'added', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'micro', e.amount_micro, 'at', e.created_at) order by e.id desc), '[]')
      from (select * from public.credit_entries k where k.tenant_id = t order by k.id desc limit 20) e));
end $$;

-- What store users can read counts credits. The real cost of a call, and so
-- the rate, is between GROS and its AI providers.
create or replace function public.fixture_usage_summary(t uuid)
returns table (feature text, used_micro bigint, held_micro bigint, day_micro bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_member(t, array['owner', 'admin']::public.tenant_role[]) then
    raise exception 'Usage reader required' using errcode = '42501';
  end if;
  return query select u.feature,
      coalesce(sum(u.credit_free_micro + u.credit_bought_micro) filter (where u.state = 'reconciled'), 0)::bigint,
      coalesce(sum(u.credit_free_micro + u.credit_bought_micro) filter (where u.state = 'reserved'), 0)::bigint,
      coalesce(sum(u.credit_free_micro + u.credit_bought_micro) filter (where u.state in ('reserved', 'reconciled')
        and u.local_date = (now() at time zone tenant.timezone)::date), 0)::bigint
    from public.usage_reservations u join public.package_cycles c on c.id = u.cycle_id and c.state = 'active'
    join public.tenants tenant on tenant.id = u.tenant_id where u.tenant_id = t group by u.feature;
end $$;
revoke select on public.usage_reservations, public.agent_runs from anon, authenticated;
grant select (id, tenant_id, cycle_id, operation_id, feature, state, local_date, expires_at, created_at,
  credit_free_micro, credit_bought_micro) on public.usage_reservations to authenticated;
grant select (id, tenant_id, agent, version, caller_key, prompt_digest, rule_ids, brand_book_version, provider, model,
  verdict, output, run_key, created_at) on public.agent_runs to authenticated;
revoke select on public.ai_calls, public.email_generations from anon, authenticated;
grant select (id, tenant_id, job_id, feature, prompt_version, provider, status, input_tokens, output_tokens,
  input_revisions, created_at) on public.ai_calls to authenticated;
grant select (id, tenant_id, result_id, job_id, request_key, created_by, source_sha256, brand_revision, target_revision,
  options, prompt_version, provider, model, state, failure_code, diagnostic, dispatches, input_tokens, output_tokens,
  response_id, output_revision, created_at, updated_at) on public.email_generations to authenticated;
-- A paused design job keeps only the amount it waits for: the person who
-- started it can read the job.
update public.figma_design_jobs set request = jsonb_set(request, '{cloneBudgetPause}',
    jsonb_build_object('requiredMicro', request->'cloneBudgetPause'->'requiredMicro'))
  where request ? 'cloneBudgetPause';
create or replace function public.pause_figma_design_budget(job uuid,lease uuid,required_micro bigint) returns boolean
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare j public.figma_design_jobs; budget jsonb;
begin
 perform private.require_service();
 if required_micro is null or required_micro<1 or required_micro>20000000 then raise exception 'Valid required ceiling needed' using errcode='23514';end if;
 select * into j from public.figma_design_jobs where id=job for update;
 if not found or j.state<>'leased' or j.lease_token is distinct from lease or j.lease_until<=now() then raise exception 'Clone lease changed' using errcode='PT409';end if;
 if j.consumer_kind<>'reference_campaign' or j.request->>'intent'<>'exact-clone' or not exists(select 1 from public.figma_clone_settings s where s.tenant_id=j.tenant_id and s.config->>'enabled'='true') then raise exception 'Staged reference job required' using errcode='42501';end if;
 if not exists(select 1 from public.tenants t join public.tenant_memberships m on m.tenant_id=t.id join public.profiles p on p.id=m.profile_id and p.status='active' where t.id=j.tenant_id and t.status='active' and m.profile_id=j.actor_id and m.status='active' and m.role in('owner','admin'))then raise exception 'Clone access changed' using errcode='42501';end if;
 budget:=public.reference_design_usage_status(j.tenant_id,j.consumer_id);
 if (budget->>'remainingMicro')::bigint>=required_micro then return false;end if;
 update public.figma_design_jobs set state='queued',lease_token=null,lease_until=null,error=null,
 request=request||jsonb_build_object('cloneBudgetPause',jsonb_build_object('requiredMicro',required_micro)),updated_at=now()where id=job;
 update public.reference_campaigns set progress='Paused at this design''s spending limit. Saved work is preserved.',updated_at=now()
 where id=j.consumer_id and tenant_id=j.tenant_id and actor_id=j.actor_id and revision=j.consumer_revision and state in('capturing','generating','repairing','rendering');
 return true;
end $$;

-- 6. Buying credits. The server calls these after it checked the person
--    (start) or the payment company's own answer (complete).

create function public.start_credit_purchase(t uuid, actor uuid, amount_minor integer, provider text, livemode boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare made uuid;
begin
  perform private.require_service();
  perform 1 from public.tenants x where x.id = t and x.status = 'active' for update;
  if not found or not exists (select 1 from public.tenant_memberships m join public.profiles p on p.id = m.profile_id
      where m.tenant_id = t and m.profile_id = actor and m.role = 'owner' and m.status = 'active' and p.status = 'active') then
    raise exception 'Active owner required' using errcode = '42501';
  end if;
  if amount_minor is null or amount_minor not between 500 and 100000 or provider is null or provider not in ('stripe', 'fake')
     or livemode is null or (provider = 'fake' and livemode) then
    raise exception 'Purchase details out of range' using errcode = '23514';
  end if;
  if not private.free_credits_open(t) then
    raise exception 'Plan ended' using errcode = 'PT409', hint = 'credits_plan_ended';
  end if;
  if (select count(*) from public.credit_purchases k where k.tenant_id = t and k.state = 'pending'
      and k.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many open checkouts' using errcode = 'PT409', hint = 'credits_too_many';
  end if;
  insert into public.credit_purchases (tenant_id, requested_by, amount_minor, provider, livemode)
    values (t, actor, amount_minor, provider, livemode) returning id into made;
  return made;
end $$;

create function public.set_credit_purchase_session(purchase uuid, session text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  update public.credit_purchases k set session_id = session
    where k.id = purchase and k.state = 'pending' and (k.session_id is null or k.session_id = session);
  if not found then raise exception 'Purchase unavailable' using errcode = 'PT409'; end if;
end $$;

-- Adds the credits of a payment the provider says is paid. The webhook and
-- the return page both call it: true for the one that added them.
create function public.complete_credit_purchase(purchase uuid, session text, amount_minor integer, currency text, livemode boolean, payment text)
returns boolean language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  k public.credit_purchases;
  store uuid;
  after_micro bigint;
begin
  perform private.require_service();
  select x.tenant_id into store from public.credit_purchases x where x.id = purchase;
  if store is null then raise exception 'Purchase unavailable' using errcode = 'PT409'; end if;
  perform 1 from public.tenants x where x.id = store for update;
  select * into k from public.credit_purchases x where x.id = purchase for update;
  if k.session_id is distinct from session or k.amount_minor is distinct from amount_minor
     or k.currency is distinct from upper(currency) or k.livemode is distinct from livemode then
    raise exception 'Payment does not match the purchase' using errcode = '23514';
  end if;
  if k.state = 'paid' then return false; end if;
  update public.credit_purchases x set state = 'paid', paid_at = now(), payment_id = payment where x.id = purchase;
  insert into public.credit_wallets as w (tenant_id, balance_micro) values (store, k.amount_minor::bigint * 10000)
    on conflict (tenant_id) do update set balance_micro = w.balance_micro + excluded.balance_micro, updated_at = now()
    returning w.balance_micro into after_micro;
  insert into public.credit_entries (tenant_id, kind, amount_micro, balance_after_micro, purchase_id, actor_id)
    values (store, 'purchase', k.amount_minor::bigint * 10000, after_micro, k.id, k.requested_by);
  perform private.post_credit_notice(store, 'credits_added:' || k.id, k.id,
    '$' || to_char(k.amount_minor / 100.0, 'FM999990.00') || ' of GROS credits were added. They stay until you use them.');
  return true;
end $$;

-- 7. Admin: the rate, and credits added or removed by hand.

create function public.admin_set_credit_markup(markup integer, shown_revision integer) returns void
language plpgsql security definer set search_path = '' as $$
declare was public.credit_settings;
begin
  perform private.require_admin(true);
  if markup is null or markup not between 100 and 1000 then
    raise exception 'Markup out of range' using errcode = '23514';
  end if;
  select * into was from public.credit_settings s where s.id for update;
  if was.revision is distinct from shown_revision then
    raise exception 'Credit settings changed elsewhere' using errcode = 'PT409';
  end if;
  update public.credit_settings s set markup_percent = markup, revision = s.revision + 1, updated_by = auth.uid(), updated_at = now() where s.id;
  perform private.admin_log('credit_markup_changed', null, 'GROS credits', jsonb_build_object('from', was.markup_percent, 'to', markup));
end $$;

-- `shown_entries` is how many additions the page showed, so a double click
-- or a second tab cannot add the same credits twice.
create function public.admin_adjust_credits(store uuid, amount_micro bigint, reason text, shown_entries integer) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  why text := btrim(coalesce(reason, ''));
  shop text;
  w public.credit_wallets;
begin
  perform private.require_admin(true);
  if amount_micro is null or amount_micro = 0 or abs(amount_micro) > 1000000000 or amount_micro % 10000 <> 0
     or char_length(why) not between 3 and 300 then
    raise exception 'Check the amount and include a reason' using errcode = '23514';
  end if;
  select x.name into shop from public.tenants x where x.id = store for update;
  if shop is null then raise exception 'Credit store unavailable' using errcode = 'PT409'; end if;
  if (select count(*) from public.credit_entries e where e.tenant_id = store) is distinct from shown_entries::bigint then
    raise exception 'Credits changed elsewhere' using errcode = 'PT409';
  end if;
  insert into public.credit_wallets (tenant_id) values (store) on conflict do nothing;
  perform private.release_stale_credit_holds(store);
  select * into w from public.credit_wallets x where x.tenant_id = store for update;
  if w.balance_micro - w.reserved_micro + amount_micro < 0 then
    raise exception 'Not enough bought credits to remove' using errcode = 'PT409', hint = 'credits_not_enough';
  end if;
  update public.credit_wallets x set balance_micro = x.balance_micro + amount_micro, updated_at = now() where x.tenant_id = store;
  insert into public.credit_entries (tenant_id, kind, amount_micro, balance_after_micro, note, actor_id)
    values (store, case when amount_micro > 0 then 'gift' else 'removed' end, amount_micro, w.balance_micro + amount_micro, why, auth.uid());
  perform private.admin_log('credits_adjusted', store, shop, jsonb_build_object('amountMicro', amount_micro, 'reason', why));
end $$;

-- A lost call must not keep a store from a new plan or lower limits.
create or replace function public.admin_set_store_plan(
  store uuid, plan uuid, billing text, trial_days integer, note text, shown_cycle uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.packages;
  c public.package_cycles;
  why text := nullif(btrim(coalesce(note, '')), '');
  shop text;
  days integer;
begin
  perform private.require_admin(true);
  select t.name into shop from public.tenants t where t.id = store for update;
  if shop is null then raise exception 'Plan store unavailable' using errcode = 'PT409'; end if;
  if billing is null or billing not in ('trial', 'paying', 'past_due', 'free', 'cancelled')
     or char_length(why) > 300
     or (trial_days is not null and trial_days not between 1 and 90) then
    raise exception 'Billing details out of range' using errcode = '23514';
  end if;
  perform private.release_stale_credit_holds(store);
  select * into c from public.package_cycles k where k.tenant_id = store and k.state = 'active';
  if c.id is distinct from shown_cycle then
    raise exception 'Plan changed elsewhere' using errcode = 'PT409';
  end if;
  select * into p from public.packages k where k.id = plan and k.active for share;
  if p.id is null then raise exception 'Plan unavailable' using errcode = 'PT409'; end if;
  if c.package_id = p.id then
    raise exception 'Already on this plan' using errcode = 'PT409';
  end if;
  days := case when billing = 'trial' then coalesce(trial_days, nullif(p.trial_days, 0)) end;
  if billing = 'trial' and days is null then
    raise exception 'Trial days required' using errcode = '23514';
  end if;
  if c.reserved_micro > 0 then
    raise exception 'AI work running' using errcode = 'PT409';
  end if;
  update public.package_cycles set state = 'closed' where tenant_id = store and state = 'active';
  insert into public.package_cycles (tenant_id, package_id, snapshot, allocation_micro, daily_micro, ends_at)
    values (store, p.id, to_jsonb(p), p.allocation_micro, p.daily_micro, now() + make_interval(days => p.cycle_days));
  insert into public.store_billing (tenant_id, status, trial_ends_at, note, updated_by, updated_at)
    values (store, billing, case when billing = 'trial' then now() + make_interval(days => days) end,
      why, auth.uid(), now())
    on conflict (tenant_id) do update set status = excluded.status, trial_ends_at = excluded.trial_ends_at,
      note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform private.admin_log('store_plan_set', store, shop, jsonb_build_object('plan', p.name,
    'fromPlan', c.snapshot->>'name', 'billing', billing, 'trialDays', days, 'note', why));
end $$;

create or replace function public.admin_set_store_limits(store uuid,cycle uuid,allocation bigint,daily bigint,email_limit integer,shown_allocation bigint,shown_daily bigint,shown_email_limit integer,reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.package_cycles; shop text; why text:=btrim(coalesce(reason,'')); used_emails integer;
begin
  perform private.require_admin(true);
  if allocation is null or allocation not between 10000 and 1000000000 or daily is null or daily not between 10000 and allocation
     or allocation%10000<>0 or daily%10000<>0
     or (email_limit is not null and email_limit not between 1 and 1000) or char_length(why) not between 3 and 300 then
    raise exception 'Check the limits and include a reason' using errcode='23514';
  end if;
  select t.name into shop from public.tenants t where t.id=store for update;
  if shop is null then raise exception 'Store unavailable' using errcode='PT409'; end if;
  perform private.release_stale_credit_holds(store);
  select * into c from public.package_cycles x where x.tenant_id=store and x.id=cycle and x.state='active' for update;
  if c.id is null or c.ends_at<=now() then raise exception 'The cycle changed or ended. Reload the store.' using errcode='PT409'; end if;
  if c.allocation_micro is distinct from shown_allocation or c.daily_micro is distinct from shown_daily or nullif(c.snapshot->>'emails_per_month','')::integer is distinct from shown_email_limit then
    raise exception 'The limits changed elsewhere. Reload before saving.' using errcode='PT409';
  end if;
  if allocation<c.used_micro+c.reserved_micro then raise exception 'The allowance cannot be less than used and reserved AI.' using errcode='23514'; end if;
  used_emails:=private.emails_started(store,c.created_at);
  if email_limit is not null and email_limit<used_emails then raise exception 'The email limit cannot be less than emails already started.' using errcode='23514'; end if;
  update public.package_cycles x set allocation_micro=allocation,daily_micro=daily,
    snapshot=jsonb_set(x.snapshot,'{emails_per_month}',coalesce(to_jsonb(email_limit),'null'::jsonb)) where x.id=c.id;
  perform private.admin_log('store_limits_changed',store,shop,jsonb_build_object('cycle',c.id,'allocationMicro',allocation,'dailyMicro',daily,'emailLimit',email_limit,'previousAllocationMicro',c.allocation_micro,'previousDailyMicro',c.daily_micro,'previousEmailLimit',c.snapshot->'emails_per_month','reason',why));
end $$;

create or replace function public.admin_plans()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'super', private.is_super_admin(),
    'credits', (select jsonb_build_object('markupPercent', s.markup_percent, 'revision', s.revision,
        'soldMinor', (select coalesce(sum(k.amount_minor), 0) from public.credit_purchases k
          where k.state = 'paid' and k.livemode and k.paid_at > now() - interval '30 days'))
      from public.credit_settings s where s.id),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'revision', p.revision,
        'priceMinor', p.price_minor, 'currency', p.currency, 'cycleDays', p.cycle_days,
        'allocationMicro', p.allocation_micro, 'dailyMicro', p.daily_micro,
        'emailsPerMonth', p.emails_per_month, 'trialDays', p.trial_days, 'description', p.description,
        'active', p.active, 'isDefault', p.is_default, 'stores', (select count(*) from public.package_cycles c
          where c.package_id = p.id and c.state = 'active'))
        order by p.active desc, p.price_minor, lower(p.name)), '[]')
      from public.packages p),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('storeId', t.id, 'store', t.name,
        'storeStatus', t.status, 'cycleId', c.id, 'planId', c.package_id, 'plan', c.snapshot->>'name',
        'priceMinor', (c.snapshot->>'price_minor')::integer,
        'billing', b.status, 'trialEndsAt', b.trial_ends_at, 'note', b.note,
        'cycleStarts', c.starts_at, 'cycleEnds', c.ends_at,
        'emailsUsed', case when c.id is null then 0 else private.emails_started(t.id, c.starts_at) end,
        'emailsLimit', nullif(c.snapshot->>'emails_per_month', '')::integer,
        'aiUsedMicro', c.used_micro, 'aiAllocationMicro', c.allocation_micro,
        'boughtMicro', coalesce(w.balance_micro, 0),
        'creditEntries', (select count(*) from public.credit_entries e where e.tenant_id = t.id))
        order by lower(t.name)), '[]')
      from public.tenants t
      left join public.package_cycles c on c.tenant_id = t.id and c.state = 'active'
      left join public.credit_wallets w on w.tenant_id = t.id
      left join public.store_billing b on b.tenant_id = t.id));
end $$;

-- 8. Who may run what.

revoke all on function private.free_credits_open(uuid), private.credit_state(uuid), private.credit_stop(uuid),
  private.post_credit_notice(uuid, text, uuid, text), private.release_stale_credit_holds(uuid, interval),
  private.is_live_ai(text), private.cover_overrun(uuid, uuid, bigint) from public, anon, authenticated, service_role;
revoke all on function public.credit_summary(uuid), public.admin_set_credit_markup(integer, integer),
  public.admin_adjust_credits(uuid, bigint, text, integer) from public, anon, service_role;
grant execute on function public.credit_summary(uuid), public.admin_set_credit_markup(integer, integer),
  public.admin_adjust_credits(uuid, bigint, text, integer) to authenticated;
revoke all on function public.start_credit_purchase(uuid, uuid, integer, text, boolean),
  public.set_credit_purchase_session(uuid, text),
  public.complete_credit_purchase(uuid, text, integer, text, boolean, text) from public, anon, authenticated;
grant execute on function public.start_credit_purchase(uuid, uuid, integer, text, boolean),
  public.set_credit_purchase_session(uuid, text),
  public.complete_credit_purchase(uuid, text, integer, text, boolean, text) to service_role;
