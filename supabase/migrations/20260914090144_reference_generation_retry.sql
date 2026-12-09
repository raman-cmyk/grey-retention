-- Explicit owner recovery of a model-only unknown result. Never replay delivery.
create or replace function public.retry_reference_campaign(t uuid,campaign uuid,expected integer)
returns void language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns; cached boolean;
begin
 perform private.require_member(t,true);
 select * into c from public.reference_campaigns
 where id=campaign and tenant_id=t and actor_id=auth.uid() for update;
 if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
 cached:=c.source_path is not null and jsonb_typeof(c.checkpoint->'replica')='object';
 if c.revision<>expected or c.state not in ('failed','unknown')
 or (c.state='unknown' and (c.draft is not null or cached is distinct from true))
 or c.checkpoint?'delivery'
 or coalesce((c.checkpoint->>'scheduleStarted')::boolean,false)
 or c.lease_until>now() then
 raise exception 'Check the existing campaign before retrying' using errcode='PT409';end if;
 update public.reference_campaigns set
 state=case when c.draft is not null then 'rendering'
   when cached then case when c.checkpoint->'replica'->>'attempt'='1'
     and c.checkpoint->'replica'->'candidate'<>'null'::jsonb then 'repairing' else 'generating' end
   else 'capturing' end,
 checkpoint=case when cached and c.draft is null
   then jsonb_build_object('replica',(c.checkpoint->'replica')||'{"inFlight":false}'::jsonb)
   else '{}'::jsonb end,
 revision=revision+1,attempts=0,error=null,progress='Retrying your saved design',
 lease_token=null,lease_until=null,available_at=now(),updated_at=now()
 where id=c.id;
end $$;
revoke all on function public.retry_reference_campaign(uuid,uuid,integer) from public,anon;
grant execute on function public.retry_reference_campaign(uuid,uuid,integer) to authenticated;
