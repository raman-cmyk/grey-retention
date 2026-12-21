-- Reference designs that stalled during generation (state unknown, no draft, no
-- delivery) could never be deleted because unknown was treated as a possible live send.
create or replace function public.remove_campaign_list_item(t uuid, card text, source_kind text, provider text default null, message text default null)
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
    if not found then raise exception 'Campaign unavailable'; end if;
    -- A design that stopped while generating never reached Klaviyo: pushing needs a
    -- finished draft and records delivery progress first. Only a real push,
    -- schedule or pullback needs a provider status check before deleting.
    if ref.state in ('scheduling','pushing') or (ref.state='unknown' and (
      ref.draft is not null or ref.checkpoint ?| array['delivery','scheduleStarted','pullbackStarted']
    )) then raise exception 'Campaign delivery needs a status check'; end if;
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
