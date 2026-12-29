-- GROS-ASK-004: an email can be about anything, so its brief has room for what,
-- when, where and a link: 600 characters, was 300. Nothing else changes: the
-- same checks, locks and grants (create or replace keeps the grants).
create or replace function public.save_campaign_setup(t uuid,request uuid,target uuid default null,expected integer default 0,input jsonb default '{}') returns uuid
language plpgsql security definer set search_path='' as $$
declare c public.campaign_setups; tz text;
begin
 perform private.require_member(t,true);
 select timezone into tz from public.tenants where id=t and status='active';
 if tz is null then raise exception 'Workspace unavailable' using errcode='42501';end if;
 if request is null or expected is null or input is null or jsonb_typeof(input)<>'object'
 or octet_length(input::text)>20000 or coalesce(input->>'mode','') not in ('single','sequence','steal')
 or length(coalesce(input->>'title','')) not between 2 and 120
 or length(coalesce(input->>'brief',''))>600
 or coalesce(input->>'channel','') not in ('email_design','email_text','sms')
 or jsonb_typeof(input->'productIds') is distinct from 'array'
 or jsonb_typeof(input->'references') is distinct from 'object'
 or jsonb_typeof(input->'skipped') is distinct from 'array'
 or length(coalesce(input->>'audience',''))>120 then
 raise exception 'Invalid setup' using errcode='22023';end if;
 if target is null then
   if expected<>0 then raise exception 'Invalid revision' using errcode='PT409';end if;
   select * into c from public.campaign_setups s where s.tenant_id=t and s.actor_id=auth.uid() and s.request_key=request;
   if found then
     if c.input is distinct from input then raise exception 'Request already used' using errcode='PT409';end if;
     return c.id;
   end if;
   if (select count(*) from public.campaign_setups s where s.tenant_id=t and s.created_at>now()-interval '1 minute')>=10 then
     raise exception 'Wait before creating more setups' using errcode='23514';end if;
   insert into public.campaign_setups(tenant_id,actor_id,request_key,input,timezone) values(t,auth.uid(),request,input,tz) returning id into target;
   return target;
 end if;
 select * into c from public.campaign_setups s where s.tenant_id=t and s.actor_id=auth.uid() and s.id=target for update;
 if not found then raise exception 'Setup unavailable' using errcode='42501';end if;
 if c.state<>'draft' or c.revision<>expected then raise exception 'Setup changed' using errcode='PT409';end if;
 update public.campaign_setups set input=save_campaign_setup.input,timezone=tz,revision=revision+1,updated_at=now() where id=c.id;
 return c.id;
end $$;
