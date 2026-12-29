-- KLV-DEL-001: a campaign deleted in Klaviyo is deleted in GROS too.
-- The server calls this only after Klaviyo itself answered: `gone` when it
-- said the campaign does not exist, otherwise when a campaign the owner asked
-- to delete is a draft or cancelled there. A timeout never gets here.
-- The removal keeps 'deleted_in_klaviyo' in `error` until the owner has read
-- the note about it.
-- When the owner asked. Rows from before this have none, and prove nothing.
alter table public.campaign_list_removals add column asked_at timestamptz;
alter table public.campaign_list_removals alter column asked_at set default now();

create function public.settle_klaviyo_removal(p_tenant uuid, p_card text, p_kind text, p_campaign text, p_gone boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  removal public.campaign_list_removals; ref public.reference_campaigns; job public.build_delivery_jobs;
  who uuid; made timestamptz;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only the server settles a removal' using errcode='42501'; end if;
  if p_campaign is null or p_gone is null then return false; end if;
  perform 1 from public.tenants where id=p_tenant and status='active' for update;
  if not found then return false; end if;
  if p_kind='reference' then
    select * into ref from public.reference_campaigns where tenant_id=p_tenant and id=p_card::uuid for update;
    if not found or ref.state not in ('scheduled','unknown') or ref.checkpoint ? 'journeyFlow'
      or ref.checkpoint->'delivery'->>'campaignId' is distinct from p_campaign then return false; end if;
    who:=ref.actor_id; made:=ref.created_at;
  elsif p_kind='build' then
    select * into job from public.build_delivery_jobs where tenant_id=p_tenant and build_id=p_card::uuid for update;
    if not found or job.campaign_id is distinct from p_campaign
      or not (job.state in ('scheduled','unknown') or (job.state='blocked' and job.intent='pullback')) then return false; end if;
    who:=job.actor_id; made:=job.created_at;
  elsif p_kind<>'provider' then return false;
  end if;
  select * into removal from public.campaign_list_removals where tenant_id=p_tenant and card_id=p_card for update;
  if removal.state='removed' then return false; end if;
  if removal.card_id is null and (not p_gone or p_kind='provider') then return false; end if;
  if p_kind='provider' and removal.provider_campaign_id is distinct from p_campaign then return false; end if;
  if p_kind='provider' then made:=removal.asked_at; end if;
  -- Connected again since, maybe to another account: there, "does not exist"
  -- says nothing about the campaign, which could still send.
  if p_gone and (made is null or exists(select 1 from public.workspace_connections
    where tenant_id=p_tenant and provider='klaviyo' and connected_at>made)) then return false; end if;
  -- The removal first: once it is 'removed', the triggers leave it alone.
  insert into public.campaign_list_removals(tenant_id,card_id,actor_id,kind,state,provider_campaign_id,cancelled_schedule,error)
    values(p_tenant,p_card,coalesce(who,removal.actor_id),
      case when p_kind='provider' then 'local' else p_kind end,'removed',p_campaign,true,
      case when p_gone then 'deleted_in_klaviyo' end)
    on conflict(tenant_id,card_id) do update set state='removed',cancelled_schedule=true,
      provider_campaign_id=excluded.provider_campaign_id,error=excluded.error;
  -- It no longer waits for Klaviyo, so its day is free for another campaign.
  if p_kind='reference' then
    update public.reference_campaigns set state='failed',error=null,
      progress=case when p_gone then 'Deleted in Klaviyo' else 'Deleted' end,
      checkpoint=checkpoint||'{"autopilotHold":true}'::jsonb,
      lease_token=null,lease_until=null,available_at='infinity',updated_at=now() where id=ref.id;
    insert into public.reference_campaign_events(tenant_id,campaign_id,actor_id,revision,detail)
      values(p_tenant,ref.id,ref.actor_id,ref.revision,
        jsonb_build_object('action',case when p_gone then 'deleted_in_klaviyo' else 'removal_confirmed' end));
  elsif p_kind='build' then
    update public.build_delivery_jobs set state='blocked',automation_hold=true,error=null,
      progress=case when p_gone then 'Deleted in Klaviyo' else 'Deleted' end,
      lease_token=null,lease_until=null,updated_at=now() where id=job.id;
  end if;
  return true;
end $$;
revoke all on function public.settle_klaviyo_removal(uuid,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.settle_klaviyo_removal(uuid,text,text,text,boolean) to service_role;
