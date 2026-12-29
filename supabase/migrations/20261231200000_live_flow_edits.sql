-- FLOW-EDIT-001. The owner edits a flow that is already in their Klaviyo by
-- talking to GROS. What they ask for waits here as a draft; Klaviyo keeps
-- sending the flow as it is until the owner clicks Push. A push keeps each
-- step as it was before, so it can be put back.

create table public.live_flow_drafts (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  klaviyo_flow text not null check (klaviyo_flow ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- Every change, oldest first, in the shape the server checks.
  changes jsonb not null default '[]' check (jsonb_typeof(changes)='array' and jsonb_array_length(changes)<=100 and pg_column_size(changes)<=400000),
  -- Goes up with every save, so an old page never overwrites a newer one.
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  primary key (tenant_id,klaviyo_flow)
);
alter table public.live_flow_drafts enable row level security;
create policy live_flow_draft_read on public.live_flow_drafts for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.live_flow_drafts from public,anon,authenticated,service_role;
grant select on public.live_flow_drafts to authenticated,service_role;

create table public.live_flow_pushes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  klaviyo_flow text not null check (klaviyo_flow ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- push: the draft goes to Klaviyo; restore: what a push changed goes back.
  kind text not null check (kind in ('push','restore')),
  restores uuid references public.live_flow_pushes(id) on delete set null,
  -- pushing: under way; done: Klaviyo has all of it; partly: not all of it is
  -- there, or GROS could not see that it is; refused: nothing was changed.
  state text not null default 'pushing' check (state in ('pushing','done','partly','refused')),
  -- One entry a step: what it was, what was asked, and what came of it.
  items jsonb not null default '[]' check (jsonb_typeof(items)='array'),
  -- What went wrong, in the owner's words.
  note text not null default '' check (length(note)<=1000),
  seq bigint generated always as identity,
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index live_flow_pushes_flow on public.live_flow_pushes(tenant_id,klaviyo_flow,seq desc);
create unique index live_flow_pushes_one on public.live_flow_pushes(tenant_id,klaviyo_flow) where state='pushing';
alter table public.live_flow_pushes enable row level security;
create policy live_flow_push_read on public.live_flow_pushes for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.live_flow_pushes from public,anon,authenticated,service_role;
grant select (id,tenant_id,klaviyo_flow,kind,restores,state,items,note,seq,actor_id,created_at,finished_at)
  on public.live_flow_pushes to authenticated,service_role;

-- A click that ended without an answer (the server stopped) holds the flow for
-- three minutes; a click itself takes less than one.
create function private.live_flow_busy(t uuid,flow text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('live_flow:'||t::text||':'||flow,0));
  update public.live_flow_pushes p set state='partly',finished_at=now()
  where p.tenant_id=t and p.klaviyo_flow=flow and p.state='pushing' and p.created_at<now()-interval '3 minutes';
  return exists (select 1 from public.live_flow_pushes p where p.tenant_id=t and p.klaviyo_flow=flow and p.state='pushing');
end $$;
revoke all on function private.live_flow_busy(uuid,text) from public,anon,authenticated,service_role;

-- The owner's draft, as the server made it from their words. `seen` is the
-- version the page had; 0 for none.
create function public.save_live_flow_draft(t uuid,flow text,seen integer,changes jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare now_at integer;
begin
  perform private.require_member(t,true);
  if flow is null or seen is null or changes is null then raise exception 'Invalid draft' using errcode='22023'; end if;
  if private.live_flow_busy(t,flow) then
    raise exception 'This flow is being pushed' using errcode='PT409',detail='pushing';
  end if;
  select d.version into now_at from public.live_flow_drafts d where d.tenant_id=t and d.klaviyo_flow=flow for update;
  if coalesce(now_at,0)<>seen then raise exception 'This draft changed' using errcode='PT409',detail='moved'; end if;
  insert into public.live_flow_drafts as d (tenant_id,klaviyo_flow,changes,updated_by)
  values (t,flow,save_live_flow_draft.changes,auth.uid())
  on conflict (tenant_id,klaviyo_flow) do update
    set changes=excluded.changes,version=d.version+1,updated_at=now(),updated_by=excluded.updated_by
  returning d.version into now_at;
  return now_at;
end $$;

-- The owner's click on Push, or on Put the old version back. One at a time
-- for a flow, and only for the draft the owner was looking at.
create function public.begin_live_flow_push(t uuid,flow text,seen integer,restores uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare made uuid; now_at integer;
begin
  perform private.require_member(t,true);
  if flow is null or seen is null then raise exception 'Invalid push' using errcode='22023'; end if;
  if private.live_flow_busy(t,flow) then
    raise exception 'This flow is being pushed' using errcode='PT409',detail='pushing';
  end if;
  select d.version into now_at from public.live_flow_drafts d where d.tenant_id=t and d.klaviyo_flow=flow for update;
  if coalesce(now_at,0)<>seen then raise exception 'This draft changed' using errcode='PT409',detail='moved'; end if;
  if restores is not null and not exists (select 1 from public.live_flow_pushes p
      where p.id=begin_live_flow_push.restores and p.tenant_id=t and p.klaviyo_flow=flow and p.kind='push' and p.state in ('done','partly')) then
    raise exception 'Unknown push' using errcode='22023';
  end if;
  insert into public.live_flow_pushes(tenant_id,klaviyo_flow,kind,restores,actor_id)
  values (t,flow,case when restores is null then 'push' else 'restore' end,restores,auth.uid())
  returning id into made;
  return made;
end $$;

-- Only the server writes what happened: before each change in Klaviyo what
-- the step was, and after it what came of it. `left_over`: the draft that
-- stays when the push ends; null keeps the draft.
create function public.record_live_flow_push(t uuid,push uuid,actor uuid,state text,items jsonb,left_over jsonb default null,note text default '')
returns boolean language plpgsql security definer set search_path='' as $$
declare p public.live_flow_pushes;
begin
  perform private.require_service();
  if state is null or state not in ('pushing','done','partly','refused') or items is null or jsonb_typeof(items)<>'array' then
    raise exception 'Invalid push state' using errcode='22023';
  end if;
  update public.live_flow_pushes x
  set state=record_live_flow_push.state,items=record_live_flow_push.items,
      note=left(coalesce(record_live_flow_push.note,''),1000),
      finished_at=case when record_live_flow_push.state='pushing' then null else now() end
  where x.id=push and x.tenant_id=t and x.actor_id=actor and x.state='pushing'
  returning x.* into p;
  if not found then return false; end if;
  if left_over is not null and state<>'pushing' then
    update public.live_flow_drafts d set changes=left_over,version=d.version+1,updated_at=now(),updated_by=actor
    where d.tenant_id=t and d.klaviyo_flow=p.klaviyo_flow;
  end if;
  return true;
end $$;

revoke all on function public.save_live_flow_draft(uuid,text,integer,jsonb),public.begin_live_flow_push(uuid,text,integer,uuid),
  public.record_live_flow_push(uuid,uuid,uuid,text,jsonb,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.save_live_flow_draft(uuid,text,integer,jsonb),public.begin_live_flow_push(uuid,text,integer,uuid) to authenticated;
grant execute on function public.record_live_flow_push(uuid,uuid,uuid,text,jsonb,jsonb,text) to service_role;
