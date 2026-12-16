-- An SMS setup can create one unscheduled Klaviyo campaign at its saved revision.
-- Claims and receipts are service-only. An uncertain create stays claimed until read back.
alter table public.campaign_sms_drafts
 add column klaviyo_draft_attempt uuid,
 add column klaviyo_campaign_id text check(klaviyo_campaign_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 add constraint sms_klaviyo_receipt_has_attempt check(klaviyo_campaign_id is null or klaviyo_draft_attempt is not null),
 add constraint sms_klaviyo_campaign_unique unique(tenant_id,klaviyo_campaign_id);

create or replace function public.save_campaign_sms_draft(t uuid,target uuid,expected integer,copy_text text,segment text default null) returns void
language plpgsql security definer set search_path='' as $$
declare d public.campaign_sms_drafts;
begin
 perform private.require_member(t,true);
 select * into d from public.campaign_sms_drafts where tenant_id=t and actor_id=auth.uid() and id=target for update;
 if not found then raise exception 'SMS draft unavailable' using errcode='42501';end if;
 if d.revision is distinct from expected or d.klaviyo_draft_attempt is not null then raise exception 'SMS draft changed' using errcode='PT409';end if;
 if copy_text is null or length(copy_text)>1000 or regexp_replace(copy_text,E'[\n\r\t]','','g') ~ '[[:cntrl:]]' or (segment is not null and segment !~ '^[A-Za-z0-9_-]{1,64}$') then raise exception 'Invalid SMS draft' using errcode='22023';end if;
 update public.campaign_sms_drafts set body=copy_text,segment_id=segment,revision=revision+1,updated_at=now() where id=d.id;
end $$;

create function public.begin_campaign_sms_klaviyo_draft(t uuid,actor uuid,target uuid,expected integer,attempt uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service required' using errcode='42501';end if;
 if attempt is null or not exists(
  select 1 from public.tenant_memberships m
  join public.tenants w on w.id=m.tenant_id
  join public.profiles p on p.id=m.profile_id
  where m.tenant_id=t and m.profile_id=actor and m.status='active' and m.role='owner' and w.status='active' and p.status='active'
 ) then raise exception 'Owner unavailable' using errcode='42501';end if;
 update public.campaign_sms_drafts d
 set klaviyo_draft_attempt=attempt,updated_at=now()
 where d.tenant_id=t and d.actor_id=actor and d.id=target and d.revision=expected
   and d.klaviyo_draft_attempt is null and d.segment_id is not null and btrim(d.body)<>'';
 return found;
end $$;

create function public.finish_campaign_sms_klaviyo_draft(t uuid,actor uuid,target uuid,expected integer,attempt uuid,remote text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service required' using errcode='42501';end if;
 update public.campaign_sms_drafts d
 set klaviyo_campaign_id=remote,klaviyo_draft_attempt=case when remote is null then null else attempt end,updated_at=now()
 where d.tenant_id=t and d.actor_id=actor and d.id=target and d.revision=expected and d.klaviyo_draft_attempt=attempt
   and (d.klaviyo_campaign_id is null or d.klaviyo_campaign_id=remote);
 return found;
end $$;

revoke all on function public.begin_campaign_sms_klaviyo_draft(uuid,uuid,uuid,integer,uuid) from public,anon,authenticated;
revoke all on function public.finish_campaign_sms_klaviyo_draft(uuid,uuid,uuid,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.begin_campaign_sms_klaviyo_draft(uuid,uuid,uuid,integer,uuid) to service_role;
grant execute on function public.finish_campaign_sms_klaviyo_draft(uuid,uuid,uuid,integer,uuid,text) to service_role;
