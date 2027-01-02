-- AUTO-RELOOK-001: while Autopilot is on, the owner also changes campaigns by
-- hand. The worker compares the calendar with what it saw last time (`seen`),
-- and takes its own campaigns out of the way of his. `relook` is what it did,
-- for the chat. A campaign the owner made, moved or changed is never touched.
alter table public.autopilot_runs add column seen jsonb check(seen is null or (jsonb_typeof(seen)='object' and octet_length(seen::text)<=200000));
-- His last change, so one made during a visit is not forgotten at its end.
alter table public.autopilot_runs add column nudged_at timestamptz;
alter table public.autopilot_runs add column relook jsonb check(relook is null or (jsonb_typeof(relook)='object' and octet_length(relook::text)<=20000));
-- replaced: GROS took its own campaign out after a change of the owner. Unlike
-- 'stopped' (the owner said no), the same idea may come back on another day.
alter table public.autopilot_items drop constraint autopilot_items_answer_check;
alter table public.autopilot_items add constraint autopilot_items_answer_check check(answer in ('final','keep','gros','planned','stopped','replaced'));

-- One look, saved as a whole. `drops`: [{item,reason}]. `days`: [{item,day}],
-- the day the owner moved a campaign of Autopilot to. `seen` is the calendar
-- as the worker read it; `note` is null when he changed nothing. Returns the
-- items that were really taken out, and only those are marked out in `seen`:
-- one he touched since this visit began, scheduled himself, on its way to
-- Klaviyo or about to be sent, stays. Then `retry` in `look` is kept, so the
-- next visit tries again.
create function public.adjust_autopilot_plan(t uuid,lease uuid,look jsonb,drops jsonb default '[]',days jsonb default '[]',note jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.autopilot_runs;x jsonb;i public.autopilot_items;j public.build_delivery_jobs;c public.reference_campaigns;gone jsonb:='[]';refused boolean:=false;began timestamptz;old jsonb;
begin
 r:=private.autopilot_lease(t,lease);
 if r.state<>'running' or jsonb_typeof(look) is distinct from 'object' or jsonb_typeof(drops) is distinct from 'array' or jsonb_array_length(drops)>40
  or jsonb_typeof(days) is distinct from 'array' or jsonb_array_length(days)>200 then raise exception 'Invalid look' using errcode='22023';end if;
 began:=r.lease_until-interval '5 minutes';
 -- A pull back of an earlier look that failed before Klaviyo did anything is
 -- asked again, as long as there is time: that email must not go out.
 update public.build_delivery_jobs d set state='queued',started=false,checks=0,available_at=now(),error=null,progress='Checking the scheduled campaign',revision=revision+1,updated_at=now()
  where d.tenant_id=t and d.state='blocked' and d.intent='pullback' and d.send_at>now()+interval '15 minutes' and (d.lease_until is null or d.lease_until<now())
   and exists(select 1 from public.autopilot_items p where p.tenant_id=t and p.card_id=d.build_id::text and p.answer='replaced')
   and not exists(select 1 from public.campaign_list_removals m where m.tenant_id=t and m.card_id=d.build_id::text and m.state='removed');
 -- He deleted it from Campaigns or in Klaviyo: that is his "do not send".
 update public.autopilot_items p set answer='stopped',updated_at=now() where p.tenant_id=t and p.source='autopilot' and p.answer='planned'
  and exists(select 1 from public.campaign_list_removals m where m.tenant_id=t and m.card_id=p.card_id and m.state='removed');
 for x in select value from jsonb_array_elements(drops) loop
  select * into i from public.autopilot_items p where p.tenant_id=t and p.id=(x->>'item')::uuid and p.actor_id=r.actor_id and p.source='autopilot' and p.answer='planned' for update;
  if not found then continue;end if;
  if exists(select 1 from public.campaign_moves m where m.tenant_id=t and m.card_id=i.card_id and (m.updated_at>=began or m.state in ('reverting','scheduling'))) then refused:=true;continue;end if;
  select * into j from public.build_delivery_jobs d where d.tenant_id=t and d.build_id::text=i.card_id for update;
  if found then
   if j.lease_until>now() or j.state not in ('scheduled','ready','blocked') or (j.state='blocked' and j.intent='pullback')
    or (j.state='scheduled' and (j.mode_revision is null or j.updated_at>=began or j.send_at<now()+interval '3 hours')) then refused:=true;continue;end if;
   update public.build_delivery_jobs set automation_hold=true,
    intent=case when j.state='scheduled' then 'pullback' else intent end,state=case when j.state='scheduled' then 'queued' else state end,
    started=case when j.state='scheduled' then false else started end,checks=case when j.state='scheduled' then 0 else checks end,
    available_at=case when j.state='scheduled' then now() else available_at end,progress=case when j.state='scheduled' then 'Checking the scheduled campaign' else progress end,
    revision=revision+1,updated_at=now() where id=j.id;
  end if;
  select * into c from public.reference_campaigns d where d.tenant_id=t and d.id::text=i.card_id for update;
  if found then
   if c.state in ('pushing','scheduling','pulling_back','unknown') or (c.state in ('ready','scheduled') and c.updated_at>=began) or (c.state='scheduled' and (not c.checkpoint ? 'autoModeRevision' or c.lease_until>now() or c.send_at is null or c.send_at<now()+interval '3 hours'
    or coalesce(c.checkpoint->'delivery'->>'campaignId','')='' or coalesce(c.checkpoint->'delivery'->>'messageId','')='')) then refused:=true;continue;end if;
   if c.state='scheduled' then
    -- The same steps as the owner's own pull back.
    update public.reference_campaigns set checkpoint=checkpoint||'{"autopilotHold":true}'::jsonb,state='pulling_back',attempts=0,error=null,progress='Checking the scheduled campaign before pullback',
     lease_until=null,lease_token=null,available_at=now(),updated_at=now() where id=c.id;
    insert into public.reference_campaign_events(tenant_id,campaign_id,actor_id,revision,detail)
     values(t,c.id,c.actor_id,c.revision,jsonb_build_object('action','autopilot_replaced','reason',left(x->>'reason',160)));
   else
    update public.reference_campaigns set checkpoint=checkpoint||'{"autopilotHold":true}'::jsonb,updated_at=now() where id=c.id;
   end if;
  end if;
  update public.autopilot_items set answer='replaced',error=null,updated_at=now() where id=i.id;
  -- The idea of his own that it came from is planned again.
  update public.autopilot_items k set state='open',error=null,updated_at=now() where k.tenant_id=t and k.answer='keep' and k.state='made' and k.id::text=i.plan->>'keep';
  look:=jsonb_set(look,'{entries}',coalesce((select jsonb_agg(case when e->>'own'=i.id::text then e||'{"own":null,"claims":false}'::jsonb else e end order by n)
   from jsonb_array_elements(look->'entries') with ordinality as l(e,n)),'[]'::jsonb));
  gone:=gone||jsonb_build_object('item',i.id,'title',i.title,'day',i.day,'reason',left(x->>'reason',160));
 end loop;
 if not refused then look:=look-'retry';end if;
 -- After the drops, so the day he chose is free. First off their old days: two
 -- campaigns may have changed places. One whose new day is still taken keeps
 -- its old day until the next look.
 select coalesce(jsonb_object_agg(p.id,p.day),'{}') into old from public.autopilot_items p where p.tenant_id=t and p.id in (select (v->>'item')::uuid from jsonb_array_elements(days) as d(v));
 update public.autopilot_items p set day=date '9000-01-01'+o.n::integer from jsonb_array_elements(days) with ordinality as o(x,n)
  where p.tenant_id=t and p.id=(o.x->>'item')::uuid and p.source='autopilot' and p.answer='planned' and p.state='made';
 for x in select value from jsonb_array_elements(days) loop
  update public.autopilot_items p set day=(x->>'day')::date,plan=jsonb_set(p.plan,'{date}',x->'day'),updated_at=now()
   where p.tenant_id=t and p.id=(x->>'item')::uuid and p.source='autopilot' and p.answer='planned' and p.state='made' and p.day is distinct from (x->>'day')::date
   and not exists(select 1 from public.autopilot_items o where o.tenant_id=t and o.id<>p.id and o.source='autopilot' and o.answer='planned' and o.state<>'failed' and o.day=(x->>'day')::date);
 end loop;
 for x in select value from jsonb_array_elements(days) loop
  update public.autopilot_items p set day=(old->>p.id::text)::date where p.tenant_id=t and p.id=(x->>'item')::uuid and p.day>=date '9000-01-01'
   and not exists(select 1 from public.autopilot_items o where o.tenant_id=t and o.id<>p.id and o.source='autopilot' and o.answer='planned' and o.state<>'failed' and o.day=(old->>p.id::text)::date);
 end loop;
 update public.autopilot_runs set seen=look,relook=case when note is null then relook else note||jsonb_build_object('at',now(),'out',gone) end,
  -- A change is answered by a new plan; until that is saved it is still due.
  planned_at=case when note is null then planned_at end,updated_at=now() where tenant_id=t;
 return gone;
end $$;
revoke all on function public.adjust_autopilot_plan(uuid,uuid,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.adjust_autopilot_plan(uuid,uuid,jsonb,jsonb,jsonb,jsonb) to service_role;

-- The owner just changed something: the worker looks again in two minutes, so
-- a few changes in a row are one look. Nothing else changes.
create function public.nudge_autopilot(t uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform private.require_member(t,true);
 update public.autopilot_runs set nudged_at=now(),available_at=least(available_at,now()+interval '2 minutes') where tenant_id=t and state='running' and problem is null;
end $$;
revoke all on function public.nudge_autopilot(uuid) from public,anon,service_role;
grant execute on function public.nudge_autopilot(uuid) to authenticated;

-- As before, and a change he made during this visit is looked at soon after it.
create or replace function public.save_autopilot_run(t uuid,lease uuid,patch jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.autopilot_runs;
begin
 r:=private.autopilot_lease(t,lease);
 if patch ? 'state' and (r.state<>'studying' or patch->>'state' not in ('reviewing','running')) then raise exception 'Invalid state' using errcode='22023';end if;
 update public.autopilot_runs set state=coalesce(patch->>'state',state),study=coalesce(patch->'study',study),problem=left(patch->>'problem',300),
  attempts=least(1000,coalesce((patch->>'attempts')::integer,attempts)),
  -- He kept a draft during this visit: it is planned now.
  available_at=case when r.state='running' and r.planned_at is null and patch->>'problem' is null then now()
   when r.state='running' and patch->>'problem' is null and r.nudged_at>=r.lease_until-interval '5 minutes' then least(coalesce((patch->>'available_at')::timestamptz,available_at),now()+interval '2 minutes')
   else coalesce((patch->>'available_at')::timestamptz,available_at) end,
  lease_token=null,lease_until=null,updated_at=now() where tenant_id=t;
end $$;
