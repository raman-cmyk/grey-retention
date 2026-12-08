-- ADM-PLANS (owner pick 10, 7 Dec 2026): plans with limits, trials and a
-- billing status per store. Payments stay fake: no payment provider is
-- connected, so a super admin sets each store's billing status by hand.
--
-- * `packages` (the plans) gain an emails-a-cycle limit (null: no limit),
--   trial days, a short description and a default flag. Price, cycle
--   length, AI budget and daily AI cap already exist. A store's running
--   cycle keeps the plan as it was (its snapshot); edits reach it at its
--   next cycle.
-- * The default plan (the old starter, found by its flag now, not its
--   name) is what a store without a plan runs on. It can be renamed and
--   changed but never retired.
-- * `store_billing`: each store's billing status (trial, paying, past
--   due, free, cancelled), when its trial ends, and a note.
-- * Limits are real: a new email build is refused (PT409 with a hint)
--   when the cycle's emails are used up, the trial has ended or the plan
--   is cancelled. An ended cycle is renewed first. A cycle renews on the
--   store's own plan (its newest revision, retired or not).
-- * `admin_plans()` reads (any platform admin); `admin_save_plan`,
--   `admin_set_store_plan` and `admin_set_store_billing` change (super
--   admin only), each written to the admin log.
-- * The number is chosen at merge time (D24).

alter table public.packages
  add column emails_per_month integer check (emails_per_month between 1 and 1000),
  add column trial_days integer not null default 0 check (trial_days between 0 and 90),
  add column description text check (char_length(description) <= 300),
  add column is_default boolean not null default false,
  add column updated_at timestamptz not null default now(),
  add constraint packages_default_active check (not is_default or active);
create unique index packages_one_default on public.packages (is_default) where is_default;
create unique index packages_name_ci on public.packages (lower(name));
update public.packages set is_default = true where name = 'Synthetic fixture starter';

create table public.store_billing (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  status text not null check (status in ('trial', 'paying', 'past_due', 'free', 'cancelled')),
  trial_ends_at timestamptz,
  note text check (char_length(note) <= 300),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check ((status = 'trial') = (trial_ends_at is not null))
);
alter table public.store_billing enable row level security;
revoke all on public.store_billing from public, anon, authenticated, service_role;

-- Emails a store started in a cycle: one per planned email, counted from
-- its first try (a failed try still used its place).
create or replace function private.emails_started(t uuid, since timestamptz)
returns integer language sql stable set search_path = '' as $$
  select count(distinct (b.run_id, b.slot))::integer from public.email_builds b
  where b.tenant_id = t and b.created_at >= since;
$$;
revoke all on function private.emails_started(uuid, timestamptz) from public, anon, authenticated, service_role;

-- A cycle renews on the store's own plan (its newest revision, even when
-- retired: stores keep a retired plan), else on the default plan.
create or replace function private.ensure_package_cycle(t uuid) returns public.package_cycles
language plpgsql security definer set search_path = '' as $$
declare p public.packages; c public.package_cycles;
begin
  perform 1 from public.tenants where id = t for update;
  select * into c from public.package_cycles where tenant_id = t and state = 'active' for update;
  if c.id is not null and c.ends_at > now() then return c; end if;
  if c.id is not null and c.reserved_micro > 0 then
    raise exception 'Resolve outstanding usage before cycle renewal' using errcode = '23514';
  end if;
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
revoke all on function private.ensure_package_cycle(uuid) from public, anon, authenticated;

-- The plan's limits, checked whenever an email build is added. The store
-- is locked first (tenant first; `create_email_build` already holds it).
-- Another try of a planned email already started this cycle is not new.
create or replace function private.email_build_plan_check()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  b public.store_billing;
  c public.package_cycles;
  cap integer;
begin
  perform 1 from public.tenants t where t.id = new.tenant_id for update;
  select * into b from public.store_billing s where s.tenant_id = new.tenant_id;
  if b.status = 'cancelled' then
    raise exception 'Plan cancelled' using errcode = 'PT409', hint = 'plan_cancelled';
  end if;
  if b.status = 'trial' and b.trial_ends_at <= now() then
    raise exception 'Trial ended' using errcode = 'PT409', hint = 'plan_trial_ended';
  end if;
  begin
    c := private.ensure_package_cycle(new.tenant_id);
  exception when sqlstate '23514' then
    -- An ended cycle with AI work still running renews later; count
    -- against it until then.
    select * into c from public.package_cycles p where p.tenant_id = new.tenant_id and p.state = 'active';
  end;
  cap := nullif(c.snapshot->>'emails_per_month', '')::integer;
  if cap is not null
     and not exists (select 1 from public.email_builds x where x.tenant_id = new.tenant_id
       and x.run_id = new.run_id and x.slot = new.slot and x.created_at >= c.starts_at)
     and private.emails_started(new.tenant_id, c.starts_at) >= cap then
    raise exception 'Cycle email limit reached' using errcode = 'PT409', hint = 'plan_email_limit';
  end if;
  return new;
end $$;
revoke all on function private.email_build_plan_check() from public, anon, authenticated, service_role;
create trigger email_builds_plan_check before insert on public.email_builds
  for each row execute function private.email_build_plan_check();

create or replace function public.admin_plans()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'super', private.is_super_admin(),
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
        'aiUsedMicro', c.used_micro, 'aiAllocationMicro', c.allocation_micro)
        order by lower(t.name)), '[]')
      from public.tenants t
      left join public.package_cycles c on c.tenant_id = t.id and c.state = 'active'
      left join public.store_billing b on b.tenant_id = t.id));
end $$;

-- Creates (plan null) or changes a plan. `revision` is the one the page
-- showed; PT409 when someone changed the plan since.
create or replace function public.admin_save_plan(
  plan uuid, revision integer, plan_name text, price_minor integer, cycle_days integer,
  allocation_micro bigint, daily_micro bigint, emails_per_month integer, trial_days integer,
  description text, active boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  saved uuid;
  words text := btrim(coalesce(plan_name, ''));
  about text := nullif(btrim(coalesce(description, '')), '');
  prev public.packages;
begin
  perform private.require_admin(true);
  if char_length(words) not between 2 and 80 then
    raise exception 'Plan name between 2 and 80 characters required' using errcode = '23514';
  end if;
  if price_minor is null or price_minor not between 0 and 10000000
     or cycle_days is null or cycle_days not between 1 and 366
     or allocation_micro is null or allocation_micro not between 10000 and 1000000000 or allocation_micro % 10000 <> 0
     or daily_micro is null or daily_micro not between 10000 and allocation_micro or daily_micro % 10000 <> 0
     or (emails_per_month is not null and emails_per_month not between 1 and 1000)
     or trial_days is null or trial_days not between 0 and 90
     or char_length(about) > 300 or active is null then
    raise exception 'Plan details out of range' using errcode = '23514';
  end if;
  if plan is null then
    begin
      insert into public.packages (name, price_minor, cycle_days, allocation_micro, daily_micro,
          emails_per_month, trial_days, description, active)
        values (words, price_minor, cycle_days, allocation_micro, daily_micro, emails_per_month, trial_days, about, active)
        returning id into saved;
    exception when unique_violation then
      raise exception 'Plan name taken' using errcode = 'PT409';
    end;
    perform private.admin_log('plan_created', null, words, jsonb_build_object('priceMinor', price_minor));
    return saved;
  end if;
  select * into prev from public.packages p where p.id = plan for update;
  if prev.id is null then raise exception 'Plan unavailable' using errcode = 'PT409'; end if;
  if prev.revision is distinct from admin_save_plan.revision then
    raise exception 'Plan changed elsewhere' using errcode = 'PT409';
  end if;
  if prev.is_default and not active then
    raise exception 'The default plan stays offered' using errcode = 'PT409';
  end if;
  begin
    update public.packages p set name = words, price_minor = admin_save_plan.price_minor,
        cycle_days = admin_save_plan.cycle_days, allocation_micro = admin_save_plan.allocation_micro,
        daily_micro = admin_save_plan.daily_micro, emails_per_month = admin_save_plan.emails_per_month,
        trial_days = admin_save_plan.trial_days, description = about, active = admin_save_plan.active,
        revision = p.revision + 1, updated_at = now()
      where p.id = plan;
  exception when unique_violation then
    raise exception 'Plan name taken' using errcode = 'PT409';
  end;
  perform private.admin_log('plan_changed', null, words,
    jsonb_build_object('fromName', prev.name, 'active', active, 'wasActive', prev.active));
  return plan;
end $$;

-- Puts a store on another plan: a new cycle starts now with the plan's
-- limits, and its billing status is set. `shown_cycle` is the cycle the
-- page showed (null: none); PT409 when it changed since. A trial runs
-- `trial_days`, or the plan's own trial when that is null.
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

-- Changes only the billing status (a payment came in, a card failed),
-- keeping the running cycle. A trial can be ended or extended here too.
create or replace function public.admin_set_store_billing(
  store uuid, billing text, trial_days integer, note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  why text := nullif(btrim(coalesce(note, '')), '');
  shop text;
  prev text;
begin
  perform private.require_admin(true);
  select t.name into shop from public.tenants t where t.id = store for update;
  if shop is null then raise exception 'Plan store unavailable' using errcode = 'PT409'; end if;
  if billing is null or billing not in ('trial', 'paying', 'past_due', 'free', 'cancelled')
     or char_length(why) > 300
     or (billing = 'trial' and (trial_days is null or trial_days not between 1 and 90)) then
    raise exception 'Billing details out of range' using errcode = '23514';
  end if;
  select b.status into prev from public.store_billing b where b.tenant_id = store;
  insert into public.store_billing (tenant_id, status, trial_ends_at, note, updated_by, updated_at)
    values (store, billing, case when billing = 'trial' then now() + make_interval(days => trial_days) end,
      why, auth.uid(), now())
    on conflict (tenant_id) do update set status = excluded.status, trial_ends_at = excluded.trial_ends_at,
      note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform private.admin_log('billing_set', store, shop, jsonb_build_object('billing', billing, 'from', prev,
    'trialDays', case when billing = 'trial' then trial_days end, 'note', why));
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_plans()',
    'public.admin_save_plan(uuid,integer,text,integer,integer,bigint,bigint,integer,integer,text,boolean)',
    'public.admin_set_store_plan(uuid,uuid,text,integer,text,uuid)',
    'public.admin_set_store_billing(uuid,text,integer,text)'
  ] loop
    execute 'revoke all on function ' || f || ' from public, anon, service_role';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
