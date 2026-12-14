-- AUD-AUTO-001: the Campaigns autopilot (owner must-have, December 2026):
-- a "Run my emails" switch, a small rules panel (emails per week and
-- no-email days; the max discount stays where it is, in brand_offers) and
-- a one-tap Pause.
--
-- * `campaign_autopilot` holds one row per workspace. Members read it;
--   only the owner changes it, through save_campaign_autopilot and
--   pause_campaign_autopilot (both record who changed what in
--   workspace_events).
-- * The planner reads the rules for every plan, the owner's own click
--   included: emails per week (2, 3 or 4; empty = GROS uses the store's
--   Klaviyo rhythm) and no-email days (weekdays and dates).
-- * With "Run my emails" on and not paused, the scheduled sweep starts the
--   next 15-day plan itself when the current plan has 3 days or fewer left
--   (autopilot_tick, service role only), and lets GROS choose the offers
--   within the owner's max discount and real codes, exactly as the owner's
--   "GROS chooses" pick. Emails stay drafts until the owner schedules them
--   (D17); the Klaviyo write lock and every live switch are unchanged.
-- * Pause stops the autopilot at once: no new plan starts, and a plan the
--   autopilot started and that is still waiting is closed. Plans the owner
--   started are never touched.
-- * strategy_runs gains `autopilot` (default false) so its runs are told
--   apart. No data is dropped or rewritten.
-- * The number is chosen at merge time (D24): it sorts after the newest
--   migration on main.

create table public.campaign_autopilot (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  enabled boolean not null default false,
  paused_at timestamptz,
  sends_per_week smallint check (sends_per_week between 2 and 4),
  blackout_weekdays smallint[] not null default '{}'
    check (cardinality(blackout_weekdays) <= 6 and blackout_weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  blackout_dates date[] not null default '{}' check (cardinality(blackout_dates) <= 60),
  -- The owner who last saved: the autopilot's plans are started in his name.
  owner_id uuid not null references public.profiles(id),
  revision integer not null default 1 check (revision >= 1),
  updated_at timestamptz not null default now()
);

alter table public.campaign_autopilot enable row level security;
create policy member_read on public.campaign_autopilot for select to authenticated
  using ((select private.is_active_member(tenant_id)));
revoke all on public.campaign_autopilot from public, anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.campaign_autopilot from service_role;
grant select on public.campaign_autopilot to authenticated, service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.campaign_autopilot from public, anon, authenticated, service_role';
  end if;
end $$;

alter table public.strategy_runs add column autopilot boolean not null default false;

-- The owner saves the switch and the rules. `expected_revision` 0 means
-- "no row yet"; a stale revision is refused (PT409). Returns the new revision.
create or replace function public.save_campaign_autopilot(
  t uuid,
  run_emails boolean,
  sends smallint,
  weekdays smallint[],
  dates date[],
  expected_revision integer
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  a public.campaign_autopilot;
  zone text;
  today date;
  kept date[];
  next_revision integer;
begin
  -- require_member locks the workspace row (tenant first).
  perform private.require_member(t, true);
  if run_emails is null then
    raise exception 'Choose whether GROS runs your emails' using errcode = '22023';
  end if;
  if sends is not null and sends not between 2 and 4 then
    raise exception 'Choose 2, 3 or 4 emails a week' using errcode = '22023';
  end if;
  weekdays := coalesce(weekdays, '{}');
  if exists (select 1 from unnest(weekdays) d where d is null or d not between 0 and 6)
     or cardinality(weekdays) > 7 then
    raise exception 'Choose days of the week' using errcode = '22023';
  end if;
  select array(select distinct d from unnest(weekdays) d order by d) into weekdays;
  if cardinality(weekdays) > 6 then
    raise exception 'Keep at least one day of the week for emails' using errcode = '22023';
  end if;
  select timezone into zone from public.tenants where id = t;
  today := (now() at time zone coalesce(zone, 'UTC'))::date;
  -- Past dates are dropped; at most 60 future dates, a year ahead at most.
  select array(select distinct d from unnest(coalesce(dates, '{}')) d
    where d is not null and d >= today order by d) into kept;
  if exists (select 1 from unnest(kept) d where d > today + 366) then
    raise exception 'Choose dates within the next year' using errcode = '22023';
  end if;
  if cardinality(kept) > 60 then
    raise exception 'Choose at most 60 no-email dates' using errcode = '22023';
  end if;
  select * into a from public.campaign_autopilot where tenant_id = t for update;
  if coalesce(a.revision, 0) <> coalesce(expected_revision, -1) then
    raise exception 'These rules changed in another window' using errcode = 'PT409';
  end if;
  next_revision := coalesce(a.revision, 0) + 1;
  insert into public.campaign_autopilot as c
    (tenant_id, enabled, paused_at, sends_per_week, blackout_weekdays, blackout_dates, owner_id, revision, updated_at)
  values (t, run_emails, null, sends, weekdays, kept, auth.uid(), next_revision, now())
  on conflict (tenant_id) do update set
    enabled = excluded.enabled,
    -- Turning the switch on starts it running; off leaves nothing paused.
    paused_at = case when excluded.enabled and not c.enabled then null
                     when not excluded.enabled then null else c.paused_at end,
    sends_per_week = excluded.sends_per_week,
    blackout_weekdays = excluded.blackout_weekdays,
    blackout_dates = excluded.blackout_dates,
    owner_id = excluded.owner_id,
    revision = excluded.revision,
    updated_at = now();
  -- Switching off closes the autopilot's own waiting plan, as a pause does.
  if not run_emails then
    update public.strategy_runs
      set state = 'failed', error_code = 'autopilot_off', lease_token = null, lease_until = null, updated_at = now()
      where tenant_id = t and autopilot and state in ('pulse_queued', 'offers_ready', 'plan_queued');
  end if;
  insert into public.workspace_events (tenant_id, actor_id, kind, detail, created_at)
  values (t, auth.uid(), 'autopilot_changed', jsonb_build_object(
    'run', run_emails, 'from_run', a.enabled,
    'sends_per_week', sends, 'weekdays', to_jsonb(weekdays), 'dates', cardinality(kept)), clock_timestamp());
  return next_revision;
end $$;

-- One tap: pause (or resume) the autopilot. Pausing closes the autopilot's
-- own waiting plan; it never touches a plan the owner started.
create or replace function public.pause_campaign_autopilot(t uuid, pause boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare a public.campaign_autopilot;
begin
  perform private.require_member(t, true);
  select * into a from public.campaign_autopilot where tenant_id = t for update;
  if not found or not a.enabled then
    raise exception 'Run my emails is off' using errcode = 'PT409';
  end if;
  if coalesce(pause, true) then
    if a.paused_at is not null then return; end if;
    update public.campaign_autopilot set paused_at = now(), updated_at = now() where tenant_id = t;
    update public.strategy_runs
      set state = 'failed', error_code = 'autopilot_paused', lease_token = null, lease_until = null, updated_at = now()
      where tenant_id = t and autopilot and state in ('pulse_queued', 'offers_ready', 'plan_queued');
  else
    if a.paused_at is null then return; end if;
    update public.campaign_autopilot set paused_at = null, updated_at = now() where tenant_id = t;
  end if;
  insert into public.workspace_events (tenant_id, actor_id, kind, detail, created_at)
  values (t, auth.uid(), case when coalesce(pause, true) then 'autopilot_paused' else 'autopilot_resumed' end,
    '{}'::jsonb, clock_timestamp());
end $$;

-- The scheduled sweep's autopilot step (service role only). For each
-- active workspace with the autopilot running whose owner is still its
-- owner: (1) a waiting autopilot plan gets GROS's offer choice; (2) when no
-- plan is open and the newest plan has 3 days or fewer left (or there is
-- none), the next 15 days start the day after it ends (tomorrow at the
-- earliest). At most one autopilot plan starts per workspace per day.
-- Returns how many plans were started or moved on.
create or replace function public.autopilot_tick(max_workspaces integer default 50)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  w record;
  today date;
  last_day date;
  moved integer := 0;
begin
  perform private.require_service();
  for w in
    select a.tenant_id, a.owner_id, tn.timezone
    from public.campaign_autopilot a
    join public.tenants tn on tn.id = a.tenant_id and tn.status = 'active'
    where a.enabled and a.paused_at is null
      and exists (select 1 from public.tenant_memberships m
        join public.profiles p on p.id = m.profile_id and p.status = 'active'
        where m.tenant_id = a.tenant_id and m.profile_id = a.owner_id
          and m.status = 'active' and m.role = 'owner')
    order by a.updated_at
    limit greatest(1, least(coalesce(max_workspaces, 50), 200))
  loop
    -- Tenant first, then its runs.
    perform 1 from public.tenants where id = w.tenant_id for update;
    today := (now() at time zone coalesce(w.timezone, 'UTC'))::date;
    -- (1) GROS chooses the offers, within the max discount and real codes.
    update public.strategy_runs
      set offer_pick = '{"mode":"auto"}'::jsonb, state = 'plan_queued', attempts = 0,
          error_code = null, updated_at = now()
      where tenant_id = w.tenant_id and autopilot and state = 'offers_ready' and start_on > today;
    if found then moved := moved + 1; continue; end if;
    -- (2) Start the next 15 days when they are due.
    continue when exists (select 1 from public.strategy_runs
      where tenant_id = w.tenant_id and state in ('pulse_queued', 'offers_ready', 'plan_queued'));
    continue when exists (select 1 from public.strategy_runs
      where tenant_id = w.tenant_id and autopilot
        and (created_at at time zone coalesce(w.timezone, 'UTC'))::date = today);
    select max(start_on) + 14 into last_day from public.strategy_runs
      where tenant_id = w.tenant_id and state = 'planned';
    continue when last_day is not null and last_day - today > 3;
    insert into public.strategy_runs (tenant_id, start_on, created_by, autopilot)
      values (w.tenant_id, greatest(today + 1, coalesce(last_day + 1, today + 1)), w.owner_id, true);
    moved := moved + 1;
  end loop;
  return moved;
end $$;

revoke all on function public.save_campaign_autopilot(uuid, boolean, smallint, smallint[], date[], integer) from public, anon;
revoke all on function public.pause_campaign_autopilot(uuid, boolean) from public, anon;
revoke all on function public.autopilot_tick(integer) from public, anon, authenticated;
grant execute on function public.save_campaign_autopilot(uuid, boolean, smallint, smallint[], date[], integer) to authenticated;
grant execute on function public.pause_campaign_autopilot(uuid, boolean) to authenticated;
grant execute on function public.autopilot_tick(integer) to service_role;
