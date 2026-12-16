-- CAMP-LIFECYCLE-001: a durable pullback remains locked until the provider
-- confirms DRAFT. Reconciliation never replays an uncertain remote mutation.
alter table public.reference_campaigns drop constraint reference_campaigns_state_check;
alter table public.reference_campaigns add constraint reference_campaigns_state_check
 check(state in ('capturing','generating','repairing','rendering','ready','pushing','scheduling','scheduled','pulling_back','failed','unknown'));

create function public.queue_reference_pullback(t uuid,campaign uuid,expected integer,confirmed boolean) returns void
language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 perform private.require_member(t,true);
 select * into c from public.reference_campaigns r where r.id=campaign and r.tenant_id=t and r.actor_id=auth.uid() for update;
 if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
 if confirmed is distinct from true then raise exception 'Confirm pullback' using errcode='23514';end if;
 if c.revision is distinct from expected then raise exception 'Campaign changed' using errcode='PT409';end if;
 if c.state='pulling_back' then return;end if;
 if c.state<>'scheduled' and not(c.state='unknown' and (c.checkpoint->'pullbackStarted'='true'::jsonb or (c.checkpoint->'scheduleStarted' is distinct from 'true'::jsonb and c.checkpoint->'delivery'->>'state'='drafted'))) then
 raise exception 'Only scheduled campaigns can be pulled back' using errcode='PT409';end if;
 if coalesce(c.checkpoint->'delivery'->>'campaignId','')='' or coalesce(c.checkpoint->'delivery'->>'messageId','')='' then
 raise exception 'Campaign identity unavailable' using errcode='23514';end if;
 update public.reference_campaigns set checkpoint=checkpoint||'{"autopilotHold":true}'::jsonb,state='pulling_back',attempts=0,error=null,progress='Checking the scheduled campaign before pullback',
   lease_until=null,lease_token=null,available_at=now(),updated_at=now() where id=c.id;
 insert into public.reference_campaign_events(tenant_id,campaign_id,actor_id,revision,detail)
 values(t,c.id,auth.uid(),c.revision,jsonb_build_object('action','pullback_requested','reconcileOnly',coalesce(c.checkpoint->'pullbackStarted','false'::jsonb)));
end $$;

create function public.finish_reference_pullback(campaign uuid,lease uuid,remote_campaign text,remote_message text) returns void
language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Only workers confirm provider state' using errcode='42501';end if;
 select * into c from public.reference_campaigns r where r.id=campaign for update;
 if not found or c.state<>'pulling_back' or lease is null or c.lease_token is distinct from lease or c.lease_until<=now() then
 raise exception 'Job lease changed' using errcode='PT409';end if;
 if remote_campaign is distinct from c.checkpoint->'delivery'->>'campaignId' or remote_message is distinct from c.checkpoint->'delivery'->>'messageId' then
 raise exception 'Provider identity changed' using errcode='PT409';end if;
 update public.reference_campaigns set state='ready',send_at=null,revision=revision+1,attempts=0,error=null,
  checkpoint=checkpoint-array['scheduleStarted','scheduleChecks','pullbackStarted','pullbackChecks','autoModeRevision'],
  lease_token=null,lease_until=null,progress='Returned to draft in Klaviyo',updated_at=now() where id=c.id;
 insert into public.reference_campaign_events(tenant_id,campaign_id,actor_id,revision,detail)
 values(c.tenant_id,c.id,c.actor_id,c.revision+1,jsonb_build_object('action','pullback_confirmed'));
end $$;
revoke all on function public.queue_reference_pullback(uuid,uuid,integer,boolean) from public,anon,service_role;
grant execute on function public.queue_reference_pullback(uuid,uuid,integer,boolean) to authenticated;
revoke all on function public.finish_reference_pullback(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.finish_reference_pullback(uuid,uuid,text,text) to service_role;

create or replace function public.claim_reference_campaign(campaign uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 select r.* into c from public.reference_campaigns r join public.tenants t on t.id=r.tenant_id and t.status='active'
 where (campaign is null or r.id=campaign) and r.state in ('capturing','generating','repairing','rendering','pushing','scheduling','pulling_back')
 and r.available_at<=now() and (r.lease_until is null or r.lease_until<now())
 and exists(select 1 from public.tenant_memberships m where m.tenant_id=r.tenant_id and m.profile_id=r.actor_id and m.role='owner' and m.status='active')
 order by r.updated_at limit 1 for update of r skip locked;
 if not found then return null;end if;
 if c.attempts>=16 then update public.reference_campaigns set state='unknown',progress='This job needs a status check',error='The retry limit was reached. Review this campaign before creating another copy.' where id=c.id;return null;end if;
 update public.reference_campaigns set lease_token=gen_random_uuid(),lease_until=now()+case when c.state in ('generating','repairing') then interval '5 minutes' else interval '3 minutes' end,attempts=attempts+1,updated_at=now() where id=c.id returning * into c;
 return to_jsonb(c);
end $$;

revoke all on function public.claim_reference_campaign(uuid) from public,anon,authenticated;
grant execute on function public.claim_reference_campaign(uuid) to service_role;
