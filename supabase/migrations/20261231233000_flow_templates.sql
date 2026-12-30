-- FLOW-TEMPLATES-001 (owner request, 30 Dec 2026): super admins edit the flow
-- templates of Add new flow, add their own, and hide and order them. GROS's
-- own templates stay in the app; one not changed here shows its original. The
-- same templates show in every store, so every active person may read them
-- and only the commands below write. A flow keeps the plan of the template it
-- was built from, so a later edit never changes a flow that exists.
--
-- The number is chosen at merge time (D24).

create table public.flow_templates (
  -- GROS's own: the name of its flow ("cart", "cart-text"). An admin's: "own-...".
  key text primary key check (key ~ '^[a-z0-9-]{2,60}$'),
  -- Null: back to the original, or deleted when it is an admin's own. The row
  -- stays, so a version number is never used twice.
  card jsonb check (jsonb_typeof(card)='object' and octet_length(card::text)<=40000),
  revision integer not null default 1 check (revision>0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index flow_templates_updated_by on public.flow_templates (updated_by);

create table public.flow_template_order (
  id boolean primary key default true check (id),
  keys text[] not null check (cardinality(keys)<=500),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index flow_template_order_updated_by on public.flow_template_order (updated_by);

alter table public.flow_templates enable row level security;
alter table public.flow_template_order enable row level security;
create policy flow_templates_read on public.flow_templates for select to authenticated
  using ((select private.is_profile_active()));
create policy flow_template_order_read on public.flow_template_order for select to authenticated
  using ((select private.is_profile_active()));
revoke all on public.flow_templates, public.flow_template_order from public, anon, authenticated, service_role;
-- Who changed a template stays in the admin log.
grant select (key, card, revision) on public.flow_templates to authenticated;
grant select (id, keys) on public.flow_template_order to authenticated;

-- Uploaded example designs: written by the server only, each under its own
-- random name. Nothing of a store is in them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('flow-template-pictures', 'flow-template-pictures', false, 4000000, array['image/webp'])
  on conflict (id) do nothing;

-- Saves one template. `expected` is the version the admin opened (0: new, or
-- the original).
create function public.admin_save_flow_template(template text, card jsonb, expected integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare saved integer;
begin
  perform private.require_admin(true);
  if template is null or expected is null or card is null or jsonb_typeof(card) <> 'object'
     or jsonb_typeof(card->'messages') is distinct from 'array'
     or jsonb_array_length(card->'messages') not between 1 and 6 then
    raise exception 'Invalid flow template' using errcode = '23514';
  end if;
  if expected = 0 then
    insert into public.flow_templates (key, card, updated_by)
      values (template, admin_save_flow_template.card, auth.uid())
      on conflict on constraint flow_templates_pkey do nothing
      returning revision into saved;
  else
    update public.flow_templates c set card = admin_save_flow_template.card, revision = c.revision + 1,
        updated_by = auth.uid(), updated_at = now()
      where c.key = template and c.revision = expected
        -- A deleted one does not come back from an old window.
        and (c.card is not null or c.key not like 'own-%')
      returning c.revision into saved;
  end if;
  if saved is null then
    raise exception 'Flow template changed' using errcode = 'PT409';
  end if;
  perform private.admin_log('flow_template_saved', null, template,
    jsonb_build_object('name', card->>'name', 'hidden', card->'hidden', 'new', expected = 0 and template like 'own-%'));
  return saved;
end $$;

-- Puts one of GROS's own back to its original, or deletes an admin's own.
create function public.admin_reset_flow_template(template text, expected integer)
returns void language plpgsql security definer set search_path = '' as $$
declare called text;
begin
  perform private.require_admin(true);
  select c.card->>'name' into called from public.flow_templates c where c.key = template for update;
  update public.flow_templates c set card = null, revision = c.revision + 1, updated_by = auth.uid(), updated_at = now()
    where c.key = template and c.revision = expected and c.card is not null;
  if not found then
    raise exception 'Flow template changed' using errcode = 'PT409';
  end if;
  perform private.admin_log(case when template like 'own-%' then 'flow_template_deleted' else 'flow_template_reset' end,
    null, template, jsonb_build_object('name', called));
end $$;

-- The order of the library. A template that is not in it comes after them.
create function public.admin_order_flow_templates(templates text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin(true);
  if templates is null or cardinality(templates) not between 1 and 500
     or (select count(distinct k) from unnest(templates) k where k ~ '^[a-z0-9-]{2,60}$') <> cardinality(templates) then
    raise exception 'Invalid order' using errcode = '23514';
  end if;
  insert into public.flow_template_order (id, keys, updated_by) values (true, templates, auth.uid())
    on conflict (id) do update set keys = excluded.keys, updated_by = excluded.updated_by, updated_at = now();
  perform private.admin_log('flow_templates_ordered', null, 'flow templates');
end $$;

do $$ declare f text; begin
  foreach f in array array['public.admin_save_flow_template(text,jsonb,integer)',
    'public.admin_reset_flow_template(text,integer)', 'public.admin_order_flow_templates(text[])'] loop
    execute 'revoke all on function ' || f || ' from public, anon, service_role';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;

-- The template a flow was built from, and what its messages are, kept as they
-- were then. Null: GROS's own recipe in the app.
alter table public.journey_flows
  add column template text,
  add column plan jsonb check (jsonb_typeof(plan)='array');

-- As in 20261231020000, and a flow can be built from a template an admin
-- changed or made: `template` in the version the owner saw.
drop function public.begin_journey_flow(uuid,uuid,text,jsonb);
create function public.begin_journey_flow(t uuid,request uuid,flow_kind text,steps jsonb,template text default null,template_revision integer default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare f uuid; old_state text; actor uuid=auth.uid(); tz text; step jsonb; n integer=0; total integer; campaign uuid; wait integer; minutes integer; pack text; texts boolean; card jsonb; plan jsonb;
begin
  perform private.require_member(t,true);
  if flow_kind is null or flow_kind not in ('cart','checkout','browse','welcome','order','winback','lasttry','visit','restock','firstproduct','shipped','delivered','checkin','again','second','best','substart','subcheckin','subupcoming','subskipped','subfailed','subcancelled') then raise exception 'Unknown flow' using errcode='22023'; end if;
  select id,state into f,old_state from public.journey_flows where tenant_id=t and actor_id=actor and request_key=request and kind=flow_kind;
  if found and old_state<>'cancelled' then return f; end if;
  -- A stale page must not reopen a flow the owner deleted.
  if found then raise exception 'This flow was deleted. Reload the page' using errcode='PT409'; end if;
  select id into f from public.journey_flows where tenant_id=t and kind=flow_kind and state<>'cancelled';
  if found then return f; end if;
  if steps is null or jsonb_typeof(steps)<>'array' or jsonb_array_length(steps) not between 1 and 6 then
    raise exception 'A flow has one to six messages' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(steps) s where jsonb_typeof(s)<>'object'
      or coalesce(s->>'reference','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(s->'waitHours') is distinct from 'number'
      or case when s->>'waitHours' ~ '^[0-9]{1,4}$' then (s->>'waitHours')::integer>5040 else true end
      or (s ? 'waitMinutes' and (jsonb_typeof(s->'waitMinutes') is distinct from 'number'
        or case when s->>'waitMinutes' ~ '^[0-9]{1,2}$' then (s->>'waitMinutes')::integer>59 else true end))
      or (s ? 'channel' and (s->>'channel' is null or s->>'channel' not in ('email','text')))) then
    raise exception 'Invalid flow steps' using errcode='22023';
  end if;
  if not exists(select 1 from jsonb_array_elements(steps) s where coalesce(s->>'channel','email')='email') then
    raise exception 'A flow has at least one email' using errcode='22023';
  end if;
  total:=jsonb_array_length(steps);
  -- The words come from the template itself and never from the page.
  if template is not null then
    select c.card into card from public.flow_templates c where c.key=template and c.revision=template_revision for share;
    if card is null or card->>'kind' is distinct from flow_kind or card->'hidden'='true'::jsonb then
      raise exception 'This template changed' using errcode='PT409',detail='template';
    end if;
    select jsonb_agg(m.value-'example' order by m.n) into plan from jsonb_array_elements(card->'messages') with ordinality m(value,n);
    if jsonb_array_length(plan)<>total or exists (
        select 1 from jsonb_array_elements(plan) with ordinality p(value,n)
        join jsonb_array_elements(steps) with ordinality s(value,n) using (n)
        where p.value->>'channel' is distinct from coalesce(s.value->>'channel','email')
          or (p.value->>'waitHours')::integer is distinct from (s.value->>'waitHours')::integer
          or (p.value->>'waitMinutes')::integer is distinct from coalesce((s.value->>'waitMinutes')::integer,0)) then
      raise exception 'This template changed' using errcode='PT409',detail='template';
    end if;
  end if;
  texts:=exists(select 1 from jsonb_array_elements(steps) s where s->>'channel'='text');
  -- Flows have their own limit, so a flow of any allowed length can be built.
  if (select count(*) from public.journey_flows where tenant_id=t and created_at>now()-interval '1 minute')>=2 then
    raise exception 'Wait a minute before building another flow' using errcode='23514';
  end if;
  select timezone into tz from public.tenants where id=t and status='active';
  if tz is null then raise exception 'Workspace unavailable' using errcode='42501'; end if;
  select design_pack into pack from public.journey_settings where tenant_id=t;
  insert into public.journey_flows(tenant_id,actor_id,request_key,kind,template,plan) values(t,actor,request,flow_kind,template,plan) returning id into f;
  for step in select value from jsonb_array_elements(steps) loop
    n:=n+1;
    wait:=(step->>'waitHours')::integer;
    minutes:=coalesce((step->>'waitMinutes')::integer,0);
    insert into public.reference_campaigns(tenant_id,actor_id,request_key,reference_id,timezone,state,progress,available_at,checkpoint)
    values(t,actor,gen_random_uuid(),(step->>'reference')::uuid,tz,'generating','Waiting for your Claude design task','infinity',
      jsonb_build_object('referenceEngine','client_claude','autopilotHold',true,
        'journeyFlow',jsonb_build_object('flow',f,'kind',flow_kind,'position',n,'of',total,'waitHours',wait,'pack',pack)
          ||case when texts then jsonb_build_object('texts',true) else '{}'::jsonb end
          ||case when texts or minutes>0 then jsonb_build_object('waitMinutes',minutes) else '{}'::jsonb end
          ||case when plan is not null then jsonb_build_object('plan',plan) else '{}'::jsonb end))
    returning id into campaign;
    insert into public.client_design_jobs(id,tenant_id,campaign_id,type,build_by) values(campaign,t,campaign,'sequence_step',now());
    insert into public.journey_flow_messages(tenant_id,flow_id,position,wait_hours,wait_minutes,channel,campaign_id)
    values(t,f,n,wait,minutes,coalesce(step->>'channel','email'),campaign);
  end loop;
  return f;
end $$;
revoke all on function public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer) to authenticated;

-- As in 20261231120000, with the template and what its messages are called.
create or replace function public.journey_flows_built(t uuid,only_flow uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',f.id,'kind',f.kind,'state',f.state,'created_at',f.created_at,'mine',f.actor_id=auth.uid(),
      'template',f.template,'titles',(select jsonb_agg(p.value->>'title' order by p.n) from jsonb_array_elements(f.plan) with ordinality p(value,n)),
      -- Built with texts: not one the owner added, and also when they were
      -- all taken out since.
      'texts',exists (select 1 from public.journey_flow_messages m where m.flow_id=f.id and m.tenant_id=t and m.channel='text' and not m.added),
      'save',(select jsonb_build_object(
          'state',case when x.state='saving' and x.updated_at<now()-interval '10 minutes' then 'paused' else x.state end,
          'flow',x.klaviyo_flow_id,'note',x.note,'held',private.journey_flow_save_holds(x),'sending',x.sending,'asked',x.sending_asked,
          'list',x.progress#>>'{list,id}')
        from public.journey_flow_saves x where x.flow_id=f.id and x.tenant_id=t),
      'messages',coalesce((
        select jsonb_agg(jsonb_build_object(
          'position',m.position,'added',m.added,'about',m.about,'channel',m.channel,'wait_hours',m.wait_hours,'wait_minutes',m.wait_minutes,'job',j.id,'status',j.status,
          'working',j.lease_until is not null and j.lease_until>now(),
          'revision',c.revision,'problem',c.error,
          'subject',c.draft->>'subject','preview',c.draft->>'preview',
          'text',case when m.channel='text' then c.draft->>'text' end,
          'html',case when only_flow is null or m.channel='text' then null else c.draft->>'html' end
        ) order by m.wait_hours,m.wait_minutes,m.position)
        from public.journey_flow_messages m
        join public.client_design_jobs j on j.campaign_id=m.campaign_id and j.tenant_id=m.tenant_id
        join public.reference_campaigns c on c.id=m.campaign_id and c.tenant_id=m.tenant_id
        where m.flow_id=f.id and m.tenant_id=t and m.removed_at is null),'[]'::jsonb)
    ) order by f.created_at desc)
    from public.journey_flows f
    where f.tenant_id=t and f.state<>'cancelled' and (only_flow is null or f.id=only_flow)),'[]'::jsonb);
end $$;
