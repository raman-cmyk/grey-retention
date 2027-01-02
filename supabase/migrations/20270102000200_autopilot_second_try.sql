-- ASK-CHAT-001: an email of Autopilot's own plan that could not be made is
-- made again by GROS, at most twice, before the owner is asked about it. Only
-- the worker holding this store's Autopilot may do so, and only for reasons
-- the application says are worth another try (`codes`).
create function public.remake_autopilot_emails(t uuid,lease uuid,codes text[]) returns integer
language plpgsql security definer set search_path='' as $$
declare r public.autopilot_runs;i public.autopilot_items;b public.email_builds;fresh uuid;key uuid;tz text;made integer:=0;
begin
 -- Workspace first, then the run, as in every other Autopilot command.
 r:=private.autopilot_lease(t,lease);
 if r.state<>'running' then return 0;end if;
 select timezone into tz from public.tenants where id=t;
 for i in select * from public.autopilot_items x where x.tenant_id=t and x.actor_id=r.actor_id and x.source='autopilot' and x.answer='planned' and x.state='made'
  and x.day>=(now() at time zone coalesce(tz,'UTC'))::date order by x.day,x.id for update loop
  select * into b from public.email_builds e where e.tenant_id=t and e.id::text=i.card_id and e.created_by=r.actor_id for update;
  if not found or b.state<>'failed' or b.error_code is null or not b.error_code=any(codes)
   or exists(select 1 from public.build_delivery_jobs j where j.tenant_id=t and j.build_id=b.id)
   -- He deleted it from Campaigns: it stays away, in every version.
   or exists(select 1 from public.campaign_list_removals x join public.email_builds d on d.tenant_id=x.tenant_id and d.id::text=x.card_id
     where x.tenant_id=t and d.run_id=b.run_id and d.slot=b.slot)
   -- He moved it himself: its day is his, so he decides.
   or exists(select 1 from public.campaign_moves m where m.tenant_id=t and m.card_id=b.id::text)
   or exists(select 1 from public.email_builds o where o.run_id=b.run_id and o.slot=b.slot and o.state<>'failed')
   or (select count(*) from public.email_builds f where f.run_id=b.run_id and f.slot=b.slot and f.state='failed')>=3 then continue;end if;
  -- A try that reached Klaviyo may have made a draft there: its key is kept
  -- through every later try, so there is never a second draft.
  select k.push_key into key from public.email_builds k where k.run_id=b.run_id and k.slot=b.slot and k.state='failed' and k.email is not null
   order by k.created_at desc limit 1;
  begin
  insert into public.email_builds(tenant_id,run_id,slot,push_key,created_by,mode,reference_id,upload_id)
   values(t,b.run_id,b.slot,coalesce(key,gen_random_uuid()),b.created_by,b.mode,b.reference_id,b.upload_id) returning id into fresh;
  update public.autopilot_items set card_id=fresh::text,updated_at=now() where id=i.id;
  update public.campaign_setups s set result=jsonb_set(s.result,'{jobs,0,id}',to_jsonb(fresh::text)),updated_at=now()
   where s.tenant_id=t and s.id=i.setup_id and s.result#>>'{jobs,0,id}'=b.id::text;
  made:=made+1;
  exception when sqlstate 'PT409' then
   -- No room left in his plan: what was made before this one stays.
   return made;
  end;
 end loop;
 return made;
end $$;
revoke all on function public.remake_autopilot_emails(uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function public.remake_autopilot_emails(uuid,uuid,text[]) to service_role;
