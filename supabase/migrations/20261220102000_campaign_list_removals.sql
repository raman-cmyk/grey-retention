-- A removed row stays removed across refreshes and cached Klaviyo results.
-- Scheduled rows remain visible until an existing delivery worker confirms pullback.
create table public.campaign_list_removals (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  card_id text not null check (length(card_id) between 1 and 120),
  actor_id uuid not null references public.profiles(id),
  kind text not null check (kind in ('local','reference','build','campaign','provider')),
  state text not null check (state in ('pending','removed','blocked')),
  provider_campaign_id text check (provider_campaign_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  message_id text check (message_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  started boolean not null default false,
  cancelled_schedule boolean not null default false,
  error text,
  primary key (tenant_id, card_id),
  check (kind <> 'provider' or (provider_campaign_id is not null and message_id is not null))
);
alter table public.campaign_list_removals enable row level security;
create policy campaign_removal_read on public.campaign_list_removals for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.campaign_list_removals from public,anon,authenticated,service_role;
grant select on public.campaign_list_removals to authenticated,service_role;
grant update (state,started,error) on public.campaign_list_removals to service_role;

create function public.remove_campaign_list_item(t uuid, card text, source_kind text, provider text default null, message text default null)
returns text language plpgsql security definer set search_path='' as $$
declare
  result text := 'removed'; ref public.reference_campaigns; build public.email_builds;
  delivery public.build_delivery_jobs; campaign public.campaigns;
begin
  perform private.require_member(t,true);
  select state into result from public.campaign_list_removals where tenant_id=t and card_id=card;
  if found then return result; end if;
  result:='removed';
  if source_kind='reference' then
    select * into ref from public.reference_campaigns where tenant_id=t and id=card::uuid and actor_id=auth.uid() for update;
    if not found or ref.state in ('scheduling','pushing','unknown') then raise exception 'Campaign delivery needs a status check'; end if;
    provider:=ref.checkpoint->'delivery'->>'campaignId';
    if ref.state='scheduled' then
      perform public.queue_reference_pullback(t,ref.id,ref.revision,true);
      result:='pending';
    elsif ref.state='pulling_back' then result:='pending';
    else
      update public.reference_campaigns set checkpoint=checkpoint||'{"autopilotHold":true}'::jsonb,
        available_at='infinity',updated_at=now() where id=ref.id;
    end if;
  elsif source_kind='build' then
    select * into build from public.email_builds where tenant_id=t and id=card::uuid and created_by=auth.uid() and not sample_draft for update;
    if not found then raise exception 'Campaign unavailable'; end if;
    if exists(select 1 from public.klaviyo_email_results where tenant_id=t and build_id=build.id and status='sent' and not sample) then
      raise exception 'Sent campaigns cannot be deleted';
    end if;
    select * into delivery from public.build_delivery_jobs where tenant_id=t and build_id=build.id and actor_id=auth.uid() for update;
    provider:=build.klaviyo_campaign_id;
    if delivery.state='scheduled' then
      perform public.change_build_delivery(t,delivery.id,delivery.revision,'pullback');
      result:='pending';
    elsif delivery.intent='pullback' and delivery.state in ('queued','checking') then result:='pending';
    elsif delivery.state in ('queued','checking','unknown') or (delivery.state is distinct from 'ready' and exists (
      select 1 from public.klaviyo_email_results where tenant_id=t and build_id=build.id and status='scheduled' and not sample
    )) then raise exception 'Pull this campaign back to draft first';
    end if;
  elsif source_kind='campaign' then
    select * into campaign from public.campaigns where tenant_id=t and id=card::uuid and not synthetic for update;
    if not found or campaign.delivery_state in ('sent','queued','preparing','prepared','scheduling','reconciling') then
      raise exception 'Campaign delivery needs a status check';
    end if;
    if campaign.delivery_state='scheduled' then
      perform public.enqueue_cancel(t,campaign.id,campaign.delivery_revision);
      result:='pending';
    end if;
  elsif source_kind='provider' then
    if card ~ '^[0-9a-f-]{36}$' then
      perform 1 from public.email_builds where tenant_id=t and id=card::uuid and created_by=auth.uid() for update;
      if exists(select 1 from public.build_delivery_jobs where tenant_id=t and build_id=card::uuid and state in ('queued','checking','unknown')) then
        raise exception 'Campaign delivery needs a status check';
      end if;
    end if;
    result:='pending';
  elsif source_kind <> 'local' then
    raise exception 'Campaign unavailable';
  end if;
  insert into public.campaign_list_removals(tenant_id,card_id,actor_id,kind,state,provider_campaign_id,message_id,cancelled_schedule)
    values(t,card,auth.uid(),source_kind,result,provider,message,result='pending')
    on conflict(tenant_id,card_id) do nothing;
  return (select state from public.campaign_list_removals where tenant_id=t and card_id=card);
end $$;
revoke all on function public.remove_campaign_list_item(uuid,text,text,text,text) from public,anon,service_role;
grant execute on function public.remove_campaign_list_item(uuid,text,text,text,text) to authenticated;

create function private.finish_campaign_list_removal() returns trigger
language plpgsql security definer set search_path='' as $$
declare target text; outcome text;
begin
  if tg_table_name='reference_campaigns' then
    target:=new.id::text;
    if old.state='pulling_back' then
      if new.state='ready' then outcome:='removed';
      elsif new.state in ('unknown','failed') then outcome:='blocked'; end if;
    end if;
  elsif tg_table_name='build_delivery_jobs' then
    target:=new.build_id::text;
    if new.intent='pullback' then
      if new.state='ready' then outcome:='removed';
      elsif new.state in ('unknown','blocked') then outcome:='blocked'; end if;
    end if;
  else
    target:=new.id::text;
    if new.delivery_state='cancelled' then outcome:='removed';
    elsif new.delivery_state in ('sent','failed') then outcome:='blocked'; end if;
  end if;
  if outcome is not null then
    update public.campaign_list_removals set state=outcome,
      error=case when outcome='blocked' then 'Klaviyo did not confirm the pullback. Check the campaign status before continuing.' end
      where tenant_id=new.tenant_id and card_id=target and state in ('pending','blocked');
  end if;
  return new;
end $$;
create trigger reference_removal_confirm after update of state on public.reference_campaigns for each row execute function private.finish_campaign_list_removal();
create trigger build_removal_confirm after update of state on public.build_delivery_jobs for each row execute function private.finish_campaign_list_removal();
create trigger campaign_removal_confirm after update of delivery_state on public.campaigns for each row execute function private.finish_campaign_list_removal();

create function private.prevent_removed_campaign_schedule() returns trigger
language plpgsql security definer set search_path='' as $$
declare target text;
begin
  if tg_table_name='build_delivery_jobs' then
    if new.intent <> 'schedule' or new.state not in ('queued','checking') then return new; end if;
    target:=new.build_id::text;
  elsif tg_table_name='reference_campaigns' then
    if new.state not in ('pushing','scheduling') then return new; end if;
    target:=new.id::text;
  else
    if new.delivery_state not in ('queued','preparing','prepared','scheduling') then return new; end if;
    target:=new.id::text;
  end if;
  if exists(select 1 from public.campaign_list_removals where tenant_id=new.tenant_id and card_id=target) then
    raise exception 'This campaign was deleted from Campaigns' using errcode='PT409';
  end if;
  return new;
end $$;
create trigger build_removal_schedule_guard before insert or update of state on public.build_delivery_jobs for each row execute function private.prevent_removed_campaign_schedule();
create trigger reference_removal_schedule_guard before update of state on public.reference_campaigns for each row execute function private.prevent_removed_campaign_schedule();
create trigger campaign_removal_schedule_guard before update of delivery_state on public.campaigns for each row execute function private.prevent_removed_campaign_schedule();

create function private.prevent_removed_design_claim() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status='claimed' and new.lease is distinct from old.lease
     and exists(select 1 from public.campaign_list_removals where tenant_id=new.tenant_id and card_id=new.campaign_id::text and state='removed') then
    raise exception 'This campaign was deleted from Campaigns' using errcode='PT409';
  end if;
  return new;
end $$;
create trigger removed_design_claim_guard before update of lease on public.client_design_jobs for each row execute function private.prevent_removed_design_claim();
