-- GROS-SMART-011: days the owner wants no campaign emails ("we are closed 3
-- to 10 January"). Their own table, not a kind of holiday: everything that
-- reads holidays plans emails for them. The planner keeps these days empty;
-- automatic flows are not touched. Only the owner adds or removes them.
create table public.closed_days (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  starts_on date not null,
  -- The last day, included.
  ends_on date not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint closed_days_range check (
    starts_on between date '1900-01-01' and date '2999-12-31'
    and ends_on between starts_on and starts_on + 92),
  constraint closed_days_once unique (tenant_id, starts_on, ends_on)
);
create index closed_days_by_end on public.closed_days (tenant_id, ends_on);
alter table public.closed_days enable row level security;
create policy tenant_read on public.closed_days
  for select to authenticated using (private.is_active_member(tenant_id));
revoke all on public.closed_days from public, anon, authenticated, service_role;
-- The planner and the chat run as the service; every write is a command.
grant select on public.closed_days to authenticated, service_role;

-- A repeated click is one row: false when these very days were there already.
create function public.save_closed_days(t uuid, first_day date, last_day date)
returns boolean language plpgsql security definer set search_path = '' as $$
declare today date; made uuid;
begin
  -- Locks the workspace, so two clicks come one after the other.
  perform private.require_member(t, true);
  -- The store's own day, as its Holidays page counts it.
  select (now() at time zone x.timezone)::date into today from public.tenants x where x.id = t;
  if first_day is null or last_day is null or last_day < first_day
    or last_day > first_day + 92 or last_day < today then
    raise exception 'Check the days' using errcode = '23514';
  end if;
  if exists (select 1 from public.closed_days c
      where c.tenant_id = t and c.starts_on = first_day and c.ends_on = last_day) then
    return false;
  end if;
  if (select count(*) from public.closed_days c
      where c.tenant_id = t and c.ends_on >= today) >= 50 then
    raise exception 'Too many closed days' using errcode = 'PT409', detail = 'too_many';
  end if;
  insert into public.closed_days (tenant_id, starts_on, ends_on, created_by)
  values (t, first_day, last_day, auth.uid())
  returning id into made;
  insert into public.workspace_events (tenant_id, actor_id, kind, entity_id, detail)
  values (t, auth.uid(), 'closed_days_added', made, jsonb_build_object('from', first_day, 'to', last_day));
  return true;
end $$;

-- Removing days that are gone already is fine: a second click changes nothing.
create function public.delete_closed_days(t uuid, days uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare gone public.closed_days;
begin
  perform private.require_member(t, true);
  delete from public.closed_days c where c.tenant_id = t and c.id = days returning * into gone;
  if gone.id is null then return; end if;
  insert into public.workspace_events (tenant_id, actor_id, kind, entity_id, detail)
  values (t, auth.uid(), 'closed_days_deleted', gone.id,
    jsonb_build_object('from', gone.starts_on, 'to', gone.ends_on));
end $$;

revoke all on function public.save_closed_days(uuid, date, date) from public, anon, service_role;
revoke all on function public.delete_closed_days(uuid, uuid) from public, anon, service_role;
grant execute on function public.save_closed_days(uuid, date, date) to authenticated;
grant execute on function public.delete_closed_days(uuid, uuid) to authenticated;
