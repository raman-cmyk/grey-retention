-- ABT-001. A/B tests inside the flows GROS builds: half of the people get
-- version A, half version B, through one random split in Klaviyo. Popup tests
-- stay in public.popup_tests and a campaign's test in its results; the A/B
-- tests page reads all three.

create table public.flow_ab_tests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  flow_id uuid not null,
  -- The flow's kind, so an old test keeps its name once the flow is deleted.
  flow_kind text not null,
  -- offer: version B has another of the store's own codes. subject: version B
  -- has another subject on the first email.
  kind text not null check (kind in ('offer','subject')),
  change jsonb not null check (jsonb_typeof(change)='object' and octet_length(change::text)<=4000),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  -- Set once the flow was seen on in Klaviyo.
  started_at timestamptz,
  -- People, goals and sales of both sides, as last read from Klaviyo.
  counts jsonb check (counts is null or (jsonb_typeof(counts)='object' and octet_length(counts::text)<=2000)),
  counted_at timestamptz,
  ended_at timestamptz,
  -- a, b: that side did better. none: no clear difference. stopped: ended
  -- before there was an answer.
  outcome text check (outcome in ('a','b','none','stopped')),
  reason text not null default '' check (length(reason)<=300),
  -- The side everyone gets since the owner chose it.
  kept text check (kept in ('a','b')),
  kept_at timestamptz,
  kept_by uuid references public.profiles(id) on delete set null,
  foreign key (tenant_id,flow_id) references public.journey_flows(tenant_id,id),
  check ((ended_at is null)=(outcome is null)),
  check (ended_at is null or started_at is not null)
);
-- One open test per flow: with two, nobody knows which change did it.
create unique index flow_ab_test_open on public.flow_ab_tests(flow_id) where ended_at is null;
create index flow_ab_tests_tenant on public.flow_ab_tests(tenant_id,created_at desc);
alter table public.flow_ab_tests enable row level security;
create policy flow_ab_tests_read on public.flow_ab_tests for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.flow_ab_tests from public,anon,authenticated,service_role;
grant select on public.flow_ab_tests to authenticated,service_role;

-- What GROS last said is worth testing next.
create table public.ab_test_ideas (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  ideas jsonb not null check (jsonb_typeof(ideas)='array' and octet_length(ideas::text)<=20000),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null
);
alter table public.ab_test_ideas enable row level security;
create policy ab_test_ideas_read on public.ab_test_ideas for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.ab_test_ideas from public,anon,authenticated,service_role;
grant select on public.ab_test_ideas to authenticated,service_role;

-- A flow that is in Klaviyo, or may be, was made with the test it had then.
create function private.flow_ab_test_closed(t uuid,flow uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.journey_flow_saves x
    where x.flow_id=flow and x.tenant_id=t and (x.state='saved' or private.journey_flow_save_holds(x)));
$$;
revoke all on function private.flow_ab_test_closed(uuid,uuid) from public,anon,authenticated;

-- The owner's test for a flow that is not in Klaviyo yet. A second one for
-- the same flow takes the place of the first. The save checks the codes
-- again: the rules on discounts live in the app.
create function public.set_flow_ab_test(t uuid,flow uuid,test_kind text,test_change jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare k text; made uuid;
begin
  -- Locks the tenant, as claiming a save does.
  perform private.require_member(t,true);
  if test_kind is null or test_kind not in ('offer','subject')
    or test_change is null or jsonb_typeof(test_change)<>'object' or octet_length(test_change::text)>4000 then
    raise exception 'Invalid test' using errcode='22023';
  end if;
  select f.kind into k from public.journey_flows f where f.id=flow and f.tenant_id=t and f.state='designing' for update;
  if not found then raise exception 'This flow was deleted' using errcode='PT409'; end if;
  if private.flow_ab_test_closed(t,flow) then
    raise exception 'This flow is in Klaviyo' using errcode='PT409';
  end if;
  delete from public.flow_ab_tests x where x.flow_id=flow and x.tenant_id=t and x.started_at is null;
  insert into public.flow_ab_tests(tenant_id,flow_id,flow_kind,kind,change,created_by)
  values (t,flow,k,test_kind,test_change,auth.uid()) returning id into made;
  return made;
end $$;

create function public.remove_flow_ab_test(t uuid,test uuid) returns void
language plpgsql security definer set search_path='' as $$
declare f uuid;
begin
  perform private.require_member(t,true);
  select x.flow_id into f from public.flow_ab_tests x where x.id=test and x.tenant_id=t and x.started_at is null for update;
  if not found then return; end if;
  if private.flow_ab_test_closed(t,f) then
    raise exception 'This flow is in Klaviyo' using errcode='PT409';
  end if;
  delete from public.flow_ab_tests x where x.id=test and x.tenant_id=t;
end $$;

-- The server read the flow in Klaviyo: since when it is on, and the numbers.
-- A finished test keeps the numbers it was decided on.
create function public.count_flow_ab_test(t uuid,test uuid,started timestamptz,test_counts jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.require_service();
  if started is null or started>now()+interval '5 minutes' then
    raise exception 'Invalid start' using errcode='22023';
  end if;
  update public.flow_ab_tests x
  set started_at=coalesce(x.started_at,least(started,now())),
      counts=coalesce(test_counts,x.counts),
      counted_at=case when test_counts is null then x.counted_at else now() end
  where x.id=test and x.tenant_id=t and x.ended_at is null
    and private.flow_ab_test_closed(t,x.flow_id);
  return found;
end $$;

create function public.end_flow_ab_test(t uuid,test uuid,test_outcome text,why text,test_counts jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.require_service();
  if test_outcome is null or test_outcome not in ('a','b','none','stopped') then
    raise exception 'Invalid outcome' using errcode='22023';
  end if;
  update public.flow_ab_tests x
  set ended_at=now(),outcome=test_outcome,reason=left(coalesce(why,''),300),
      counts=coalesce(test_counts,x.counts),
      counted_at=case when test_counts is null then x.counted_at else now() end
  where x.id=test and x.tenant_id=t and x.ended_at is null and x.started_at is not null;
  return found;
end $$;

-- Klaviyo confirmed that everyone gets this side now, on an owner's click.
-- Before there was an answer, that ends the test without one.
create function public.keep_flow_ab_test_side(t uuid,test uuid,side text,actor uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.require_service();
  if side is null or side not in ('a','b') or actor is null then
    raise exception 'Invalid side' using errcode='22023';
  end if;
  if not private.journey_owner(t,actor) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  update public.flow_ab_tests x
  set kept=side,kept_at=now(),kept_by=actor,
      started_at=coalesce(x.started_at,now()),
      ended_at=coalesce(x.ended_at,now()),
      outcome=coalesce(x.outcome,'stopped'),
      -- A page that read the changed split a moment before this record
      -- stopped the test in another name.
      reason=case when x.outcome is null or (x.outcome='stopped' and x.kept is null and x.ended_at>now()-interval '10 minutes') then 'You ended it before there was an answer.' else x.reason end
  where x.id=test and x.tenant_id=t and private.flow_ab_test_closed(t,x.flow_id);
  return found;
end $$;

create function public.save_ab_test_ideas(t uuid,new_ideas jsonb,actor uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform private.require_service();
  if new_ideas is null or jsonb_typeof(new_ideas)<>'array' or actor is null then
    raise exception 'Invalid ideas' using errcode='22023';
  end if;
  if not private.journey_owner(t,actor) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  insert into public.ab_test_ideas(tenant_id,ideas,created_by) values (t,new_ideas,actor)
  on conflict (tenant_id) do update set ideas=excluded.ideas,created_at=now(),created_by=excluded.created_by;
end $$;

-- As in 20261229120000, and the flow's test ends with it.
create or replace function public.cancel_journey_flow(t uuid,flow uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_member(t,true);
  if exists (select 1 from public.journey_flow_saves x where x.flow_id=flow and x.tenant_id=t
      and private.journey_flow_save_holds(x)) then
    raise exception 'This flow is in Klaviyo' using errcode='PT409';
  end if;
  update public.journey_flows set state='cancelled',updated_at=now() where id=flow and tenant_id=t and state='designing';
  if not found then return; end if;
  update public.client_design_jobs j set status='cancelled',lease=null,lease_until=null,updated_at=now()
  from public.journey_flow_messages m
  where m.flow_id=flow and m.tenant_id=t and j.campaign_id=m.campaign_id and j.tenant_id=t;
  insert into public.client_design_events(job_id,event,details)
  select m.campaign_id,'cancelled',jsonb_build_object('actor',auth.uid())
  from public.journey_flow_messages m where m.flow_id=flow and m.tenant_id=t;
  -- ABT-001: its test goes with it; one that ran keeps its numbers.
  delete from public.flow_ab_tests x where x.flow_id=flow and x.tenant_id=t and x.started_at is null;
  update public.flow_ab_tests x set ended_at=now(),outcome='stopped',reason='The flow was deleted.'
  where x.flow_id=flow and x.tenant_id=t and x.ended_at is null;
end $$;

revoke all on function public.set_flow_ab_test(uuid,uuid,text,jsonb),
  public.remove_flow_ab_test(uuid,uuid),
  public.count_flow_ab_test(uuid,uuid,timestamptz,jsonb),
  public.end_flow_ab_test(uuid,uuid,text,text,jsonb),
  public.keep_flow_ab_test_side(uuid,uuid,text,uuid),
  public.save_ab_test_ideas(uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.set_flow_ab_test(uuid,uuid,text,jsonb),
  public.remove_flow_ab_test(uuid,uuid) to authenticated;
grant execute on function public.count_flow_ab_test(uuid,uuid,timestamptz,jsonb),
  public.end_flow_ab_test(uuid,uuid,text,text,jsonb),
  public.keep_flow_ab_test_side(uuid,uuid,text,uuid),
  public.save_ab_test_ideas(uuid,jsonb,uuid) to service_role;
