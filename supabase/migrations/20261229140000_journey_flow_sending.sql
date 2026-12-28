-- FLOW-104. Turning a flow GROS saved in Klaviyo on and off, and the
-- store's Smart Sending choice for the flows GROS makes.

-- What Klaviyo last confirmed for a saved flow, recorded by the server after
-- it read the status back: live (on), off (a draft again) or gone (Klaviyo
-- no longer has it). The screens still ask Klaviyo; this is what they fall
-- back on, with who had it confirmed last and when.
alter table public.journey_flow_saves
  add column sending text check (sending in ('live','off','gone')),
  add column sending_at timestamptz,
  add column sending_by uuid references public.profiles(id) on delete set null,
  -- What GROS last asked Klaviyo for and has not seen confirmed or refused:
  -- written before Klaviyo is asked, cleared when Klaviyo confirms or
  -- clearly refuses.
  add column sending_asked text check (sending_asked in ('live','off')),
  add column sending_asked_at timestamptz,
  add column sending_asked_by uuid references public.profiles(id) on delete set null;

-- An owner of this workspace, for the server's own commands.
create function private.journey_owner(t uuid,actor uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.tenant_memberships m
    join public.profiles p on p.id=m.profile_id and p.status='active'
    where m.profile_id=actor and m.tenant_id=t and m.status='active' and m.role='owner'
  );
$$;
revoke all on function private.journey_owner(uuid,uuid) from public,anon,authenticated;

-- Before Klaviyo is asked to turn the flow on or off, the server records
-- what it is about to ask; null takes that back after Klaviyo's clear no.
create function public.ask_journey_flow_sending(t uuid,flow uuid,klaviyo_flow text,asked text,actor uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform private.require_service();
  if (asked is not null and asked not in ('live','off')) or klaviyo_flow is null or actor is null then
    raise exception 'Invalid sending state' using errcode='22023';
  end if;
  if not private.journey_owner(t,actor) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  update public.journey_flow_saves x
  set sending_asked=asked,
      sending_asked_at=case when asked is null then null else now() end,
      sending_asked_by=case when asked is null then null else actor end
  where x.flow_id=flow and x.tenant_id=t and x.state='saved' and x.klaviyo_flow_id=klaviyo_flow
    and exists (select 1 from public.journey_flows f where f.id=x.flow_id and f.tenant_id=t and f.state='designing');
  return found;
end $$;

-- Recorded only by the server, only for the flow GROS saved under this id,
-- only while that flow is still kept in GROS, and only in the name of an
-- owner of that workspace.
create function public.mark_journey_flow_sending(t uuid,flow uuid,klaviyo_flow text,sending text,actor uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform private.require_service();
  if sending is null or sending not in ('live','off','gone') or klaviyo_flow is null or actor is null then
    raise exception 'Invalid sending state' using errcode='22023';
  end if;
  if not private.journey_owner(t,actor) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  update public.journey_flow_saves x
  set sending=mark_journey_flow_sending.sending,sending_at=now(),sending_by=actor,
      sending_asked=null,sending_asked_at=null,sending_asked_by=null
  where x.flow_id=flow and x.tenant_id=t and x.state='saved' and x.klaviyo_flow_id=klaviyo_flow
    and exists (select 1 from public.journey_flows f where f.id=x.flow_id and f.tenant_id=t and f.state='designing');
  return found;
end $$;

-- A saved flow that Klaviyo just said it no longer has is not held: the
-- owner can delete it from GROS and build it again. Only for two minutes
-- after Klaviyo said so, so one wrong answer never leaves a flow that is
-- still in Klaviyo open to deletion here; the removal asks Klaviyo again.
create or replace function private.journey_flow_save_holds(s public.journey_flow_saves)
returns boolean language sql stable set search_path='' as $$
  select not (coalesce(s.sending,'')='gone' and coalesce(s.sending_at>=now()-interval '2 minutes',false)) and (s.state='saved'
    or (s.state='saving' and s.updated_at>=now()-interval '10 minutes')
    or coalesce(s.progress#>>'{asked,flow}','')<>'');
$$;
revoke all on function private.journey_flow_save_holds(public.journey_flow_saves) from public,anon,authenticated;

-- The Flows screens also get what Klaviyo last confirmed, and what GROS
-- asked for that is not confirmed yet.
create or replace function public.journey_flows_built(t uuid,only_flow uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',f.id,'kind',f.kind,'state',f.state,'created_at',f.created_at,'mine',f.actor_id=auth.uid(),
      'save',(select jsonb_build_object(
          'state',case when x.state='saving' and x.updated_at<now()-interval '10 minutes' then 'paused' else x.state end,
          'flow',x.klaviyo_flow_id,'note',x.note,'held',private.journey_flow_save_holds(x),'sending',x.sending,'asked',x.sending_asked)
        from public.journey_flow_saves x where x.flow_id=f.id and x.tenant_id=t),
      'messages',coalesce((
        select jsonb_agg(jsonb_build_object(
          'position',m.position,'wait_hours',m.wait_hours,'job',j.id,'status',j.status,
          'working',j.lease_until is not null and j.lease_until>now(),
          'revision',c.revision,'problem',c.error,
          'subject',c.draft->>'subject','preview',c.draft->>'preview',
          'html',case when only_flow is null then null else c.draft->>'html' end
        ) order by m.position)
        from public.journey_flow_messages m
        join public.client_design_jobs j on j.campaign_id=m.campaign_id and j.tenant_id=m.tenant_id
        join public.reference_campaigns c on c.id=m.campaign_id and c.tenant_id=m.tenant_id
        where m.flow_id=f.id and m.tenant_id=t),'[]'::jsonb)
    ) order by f.created_at desc)
    from public.journey_flows f
    where f.tenant_id=t and f.state<>'cancelled' and (only_flow is null or f.id=only_flow)),'[]'::jsonb);
end $$;

-- The store's choices for the flows GROS makes. Smart Sending is Klaviyo's
-- own: it skips a flow email for someone who just got another email. On
-- unless the owner turns it off; it is read when a flow is saved, so a
-- change applies to flows saved after it.
create table public.journey_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  smart_sending boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
alter table public.journey_settings enable row level security;
create policy journey_settings_read on public.journey_settings for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.journey_settings from public,anon,authenticated,service_role;
grant select on public.journey_settings to authenticated,service_role;

-- The owner's switch.
create function public.set_journey_smart_sending(t uuid,enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_member(t,true);
  if enabled is null then raise exception 'Invalid setting' using errcode='22023'; end if;
  insert into public.journey_settings(tenant_id,smart_sending,updated_by) values (t,enabled,auth.uid())
  on conflict (tenant_id) do update set smart_sending=excluded.smart_sending,updated_at=now(),updated_by=excluded.updated_by;
end $$;

revoke all on function public.mark_journey_flow_sending(uuid,uuid,text,text,uuid),
  public.ask_journey_flow_sending(uuid,uuid,text,text,uuid),
  public.set_journey_smart_sending(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.mark_journey_flow_sending(uuid,uuid,text,text,uuid),
  public.ask_journey_flow_sending(uuid,uuid,text,text,uuid) to service_role;
grant execute on function public.set_journey_smart_sending(uuid,boolean) to authenticated;
