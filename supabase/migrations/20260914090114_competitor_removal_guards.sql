-- GROS-INS-003 review fixes (4 Dec 2026). Remove now holds in the
-- database, not only in the app's readers, and a best pick can never stop
-- the inbox from deleting an email.
--
-- * A best pick goes with its email: `flag_inbox_message` deletes an
--   email flagged as not a brand's, and the pick no longer refuses that
--   (which failed the inbox poll on every retry).
-- * A removed email (090113) is out of reach of every store: members no
--   longer read its row or its screenshot, a build cannot follow it, a
--   library block whose only emails are removed is no longer offered, and
--   the older reference commands (render, first draft, GROS chat) refuse
--   it as they refuse an email of a brand not followed. Each function
--   below is copied from the database as the migrations before this one
--   leave it (090011 rewrote some in place), unchanged but for the one
--   `removed_at is null` condition.
-- * The partial index on removed emails helped no reader (they all skip
--   removed emails); it is dropped.
-- * Best picks: the operator policy uses the cached form, the server's
--   client may only read the table, and a reason is one line (tabs and
--   line breaks become spaces).
--
-- No workspace row is touched and no lock order changes. The number is
-- chosen at merge time (D24).

alter table public.competitor_best_picks
  drop constraint competitor_best_picks_email_id_fkey,
  add constraint competitor_best_picks_email_id_fkey
    foreign key (email_id) references public.competitor_emails(id) on delete cascade,
  add constraint competitor_best_picks_note_line check (note !~ '[[:cntrl:]]');

drop index public.competitor_emails_removed;

drop policy operator_read on public.competitor_best_picks;
create policy operator_read on public.competitor_best_picks for select to authenticated
  using ((select private.is_operator()));
revoke insert, update, delete, truncate, references, trigger on public.competitor_best_picks from service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.competitor_best_picks from service_role';
  end if;
end $$;

-- Members read the emails of brands their workspace follows, never a
-- removed one (platform admins keep `operator_read`).
drop policy subscriber_read on public.competitor_emails;
create policy subscriber_read on public.competitor_emails for select to authenticated
  using (private.capture_access(capture_id) and removed_at is null);

-- Pick an email (or change why), never a removed one. As in 090113, with
-- the reason on one line.
create or replace function public.admin_set_best_pick(email uuid, note text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.competitor_emails; clean text := btrim(regexp_replace(coalesce(note, ''), '\s+', ' ', 'g'));
begin
  if not private.is_operator() then raise exception 'Platform admin required' using errcode = '42501'; end if;
  if char_length(clean) not between 1 and 200 then
    raise exception 'Say in one sentence (at most 200 characters) why it is a best pick' using errcode = '23514';
  end if;
  select * into e from public.competitor_emails where id = email for update;
  if e.id is null then raise exception 'Email not found' using errcode = 'PT409'; end if;
  if e.removed_at is not null then
    raise exception 'This email was removed from Inspiration. Restore it first' using errcode = 'PT409';
  end if;
  insert into public.competitor_best_picks (email_id, note, picked_by) values (email, clean, auth.uid())
  on conflict (email_id) do update set note = excluded.note, picked_by = excluded.picked_by, picked_at = now();
end $$;

-- public.enqueue_render, as the database has it now, refusing a removed email.
CREATE OR REPLACE FUNCTION public.enqueue_render(t uuid, campaign uuid, expected_copy integer, expected_design integer, source text DEFAULT 'fixture_structure'::text, source_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.campaigns;b public.brand_profiles;k public.brand_kits;assets jsonb;input jsonb;j uuid;prior public.design_renders;feedback public.render_reviews;
begin
 perform private.require_member(t,true);perform 1 from public.tenants where id=t for update;
 select * into c from public.campaigns where id=campaign and tenant_id=t for update;
 if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
 if c.copy_revision is distinct from expected_copy or c.design_revision is distinct from expected_design then raise exception 'Stale render inputs' using errcode='PT409';end if;
 if c.calendar_state<>'approved' or c.copy_state<>'approved' or c.delivery_state in ('queued','preparing','prepared','scheduling','scheduled','sent','reconciling') then raise exception 'Current copy approval required or delivery active' using errcode='23514';end if;
 if exists(select 1 from public.designer_assignments where campaign_id=c.id and state<>'cancelled') then raise exception 'Human assignment active; admin must cancel it before changing paths' using errcode='23514';end if;
 perform private.assert_campaign_guards(c);
 if source not in ('fixture_structure','own_template','reference_structure') or (source='own_template' and not exists(select 1 from public.own_templates x where x.id=source_id and x.tenant_id=t)) or (source='reference_structure' and not exists(select 1 from public.competitor_emails e where e.id=source_id and e.removed_at is null and private.capture_access(e.capture_id))) then raise exception 'Authorized structure required' using errcode='42501';end if;
 select * into b from public.brand_profiles where tenant_id=t;
 select * into k from public.brand_kits where tenant_id=t;
 if c.channel='email_design' and (k.approved_by is null or cardinality(k.colors)=0 or cardinality(k.fonts)=0) then raise exception 'Approve brand kit before image rendering' using errcode='23514';end if;
 select coalesce(jsonb_object_agg(a.id::text,a.revision),'{}') into assets from (select * from public.assets where tenant_id=t and category in ('logo','product','lifestyle','proof') and (product_id is null or product_id=c.product_id) order by case when category='logo' then 0 else 1 end,id limit 3) a;
 if c.channel='email_design' and assets='{}' then raise exception 'Usable approved-input assets required' using errcode='23514';end if;
 select * into prior from public.design_renders where campaign_id=c.id and revision=c.design_revision;
 if c.design_state='revisions_requested' then select * into feedback from public.render_reviews where render_id=prior.id and decision='revision' order by created_at desc limit 1;end if;
 input:=jsonb_build_object('brand',b.revision,'kit',k.revision,'assets',case when c.channel='email_text' then '{}'::jsonb else assets end,'channel',c.channel,'calendar',c.calendar_revision,'copy',c.copy_revision,'design',c.design_revision,'source',source,'sourceId',source_id,'structure',case when source='reference_structure' then (select micro->'strips' from public.competitor_emails where id=source_id) when source='own_template' then (select skeleton->'sections' from public.own_templates where id=source_id and tenant_id=t) else jsonb_build_array('Hero','Copy','CTA') end,'baseRenderId',prior.id,'section',feedback.section,'feedback',feedback.feedback);
 if not private.render_inputs_current(t,input) then raise exception 'Current private assets and approved kit required' using errcode='23514';end if;
 insert into public.job_runs(tenant_id,campaign_id,kind,idempotency_key,input,created_by) values(t,c.id,'design.render','render:'||c.id||':'||c.copy_revision||':'||c.design_revision||':'||encode(extensions.digest(input::text,'sha256'),'hex'),input,auth.uid()) on conflict(tenant_id,idempotency_key) do update set idempotency_key=excluded.idempotency_key returning id into j;return j;
end $function$;

-- public.draft_from_structure, as the database has it now, refusing a removed email.
CREATE OR REPLACE FUNCTION public.draft_from_structure(t uuid, source text, source_id uuid, input jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare structure jsonb;c uuid;
begin
 perform private.require_member(t,true);perform 1 from public.tenants where id=t for update;
 if source='own_template' then select skeleton->'sections' into structure from public.own_templates where id=source_id and tenant_id=t;
 elsif source='reference_structure' then select micro->'strips' into structure from public.competitor_emails where id=source_id and removed_at is null and private.capture_access(capture_id);
 else raise exception 'Authorized own template or subscribed structural reference required' using errcode='42501';end if;
 if structure is null then raise exception 'Structure unavailable in this tenant' using errcode='42501';end if;
 if (input->>'planned_at')::timestamptz<=now() then raise exception 'Future campaign date required' using errcode='23514';end if;
 c:=public.save_campaign(t,null,0,input||jsonb_build_object('reference_notes','Authorized structure only. Original brand facts/assets/copy; source executed creative is not reused.'));
 update public.campaigns set lineage=lineage||jsonb_build_object('structureSource',source,'structureId',source_id,'structure',structure,'copyReusable',false,'crossClientPublication',false,'synthetic',true),synthetic=true where id=c;
 insert into public.campaign_events(tenant_id,campaign_id,actor_id,action,detail) values(t,c,auth.uid(),'structural_draft_created',jsonb_build_object('source',source,'sourceId',source_id,'approvalBypass',false));return c;
end $function$;

-- public.ask_fixture_gros, as the database has it now, refusing a removed email.
CREATE OR REPLACE FUNCTION public.ask_fixture_gros(t uuid, chat uuid, campaign uuid, question text, intent text DEFAULT 'explain'::text, value text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.campaigns;conv public.conversations;proposal uuid;payload jsonb;body text;budget uuid;op uuid:=gen_random_uuid();revisions jsonb;
begin
 if not private.chat_visible(t,chat) then raise exception 'Conversation unavailable' using errcode='42501';end if;
 perform private.require_member(t);
 select * into conv from public.conversations where id=chat and tenant_id=t for update;
 if conv.visibility='private' and conv.creator_id is distinct from auth.uid() then raise exception 'Conversation unavailable' using errcode='42501';end if;
 if conv.status<>'active' or question is null or length(btrim(question)) not between 1 and 5000 or intent is null or intent not in ('explain','edit_goal','select_reference','schedule','cancel','request_assignment') then raise exception 'Validated question and intent required' using errcode='23514';end if;
 select * into c from public.campaigns where id=campaign and tenant_id=t;
 if c.id is null then raise exception 'Campaign unavailable' using errcode='42501';end if;
 if intent in ('schedule','cancel','request_assignment') then perform private.require_member(t,true);end if;
 if intent='schedule' and (c.delivery_state<>'ready' or not exists(select 1 from public.delivery_packages where campaign_id=c.id and revision=c.delivery_revision)) then raise exception 'Current ready package required for scheduling proposal' using errcode='23514';end if;
 if intent='cancel' and c.delivery_state not in ('queued','scheduled','reconciling','failed') then raise exception 'Active delivery intent required for cancellation proposal' using errcode='23514';end if;
 if intent='request_assignment' and (c.calendar_state<>'approved' or c.copy_state<>'approved' or c.delivery_state not in ('not_ready','ready','cancelled','failed')) then raise exception 'Current owner-approved copy required for assignment request' using errcode='23514';end if;
 if intent='select_reference' and (c.delivery_state not in ('not_ready','ready','failed','cancelled') or (c.calendar_state='approved' and not private.is_active_member(t,array['owner']::public.tenant_role[]))) then raise exception 'Permitted editable draft required' using errcode='23514';end if;
 if intent='edit_goal' and (length(coalesce(value,'')) not between 1 and 5000 or c.delivery_state not in ('not_ready','ready','failed','cancelled') or (c.calendar_state='approved' and not private.is_active_member(t,array['owner']::public.tenant_role[]))) then raise exception 'Permitted editable draft required' using errcode='23514';end if;
 if intent='select_reference' and not exists(select 1 from public.competitor_emails e where e.id=nullif(value,'')::uuid and e.removed_at is null and private.capture_access(e.capture_id)) then raise exception 'Subscribed reference required' using errcode='42501';end if;
 budget:=private.reserve_budget(t,op::text,'gros',1000);
 revisions:=jsonb_build_object('calendar',c.calendar_revision,'copy',c.copy_revision,'design',c.design_revision,'delivery',c.delivery_revision);
 body:='Here is where "'||c.title||'" stands.'
  ||E'\n\nGoal: '||coalesce(nullif(btrim(c.goal),''),'not set yet')
  ||E'\nCalendar: '||case c.calendar_state when 'proposed' then 'waiting for your approval' when 'approved' then 'approved' when 'rejected' then 'rejected' else c.calendar_state end
  ||E'\nCopy: '||case c.copy_state when 'draft' then 'draft' when 'pending_approval' then 'waiting for your approval' when 'approved' then 'approved' when 'rejected' then 'rejected' else c.copy_state end
  ||E'\nDesign: '||case c.design_state when 'unassigned' then 'no designer yet' when 'assigned' then 'with a designer' when 'submitted' then 'design ready for review' when 'revisions_requested' then 'changes requested' when 'owner_approved' then 'approved' else c.design_state end
  ||E'\nDelivery: '||case c.delivery_state when 'not_ready' then 'not ready yet' when 'ready' then 'ready to schedule' when 'scheduled' then 'scheduled' when 'sent' then 'sent' when 'failed' then 'failed - needs attention' when 'cancelled' then 'cancelled' when 'blocked' then 'blocked - needs attention' else 'in progress' end
  ||E'\n\nNext step: '||case
      when c.calendar_state<>'approved' then 'approve this campaign on the calendar.'
      when c.copy_state<>'approved' then 'review and approve the copy.'
      when c.design_state<>'owner_approved' then 'get the design done and approve it.'
      when c.delivery_state in ('not_ready','ready') then 'schedule it to send.'
      when c.delivery_state in ('failed','blocked') then 'check the delivery problem on the campaign page.'
      else 'nothing for you right now.' end
  ||case when c.lineage->>'origin'='owner_import' then E'\nStarted from: an email you added.' when c.lineage ? 'origin' then E'\nStarted from: '||replace(c.lineage->>'origin','_',' ')||'.' else '' end
  ||case when nullif(btrim(coalesce(c.reference_notes,'')),'') is not null then E'\nNotes: '||left(btrim(c.reference_notes),500) else '' end
  ||E'\n\nGROS can report campaign status today. Answers to open questions like yours are coming soon.';
 insert into public.chat_messages(tenant_id,conversation_id,actor_id,role,body) values(t,chat,auth.uid(),'user',question);
 if intent<>'explain' then
  payload:=case intent when 'edit_goal' then jsonb_build_object('goal',value) when 'select_reference' then jsonb_build_object('emailId',value) when 'schedule' then jsonb_build_object('packageId',(select id from public.delivery_packages where campaign_id=c.id and revision=c.delivery_revision)) else '{}'::jsonb end;
  body:=body||E'\n\nProposed change: '||case intent when 'edit_goal' then 'set the goal to "'||left(value,300)||'"' when 'select_reference' then 'use a reference email' when 'schedule' then 'schedule this campaign' when 'cancel' then 'cancel the scheduled send' when 'request_assignment' then 'ask Grey to assign a designer' end
   ||E'.\nNothing changes until you confirm it below. Editing the goal or reference resets creative approvals.';
  insert into public.chat_proposals(tenant_id,conversation_id,actor_id,campaign_id,kind,target_revisions,payload,consequence) values(t,chat,auth.uid(),c.id,intent,revisions,payload,'Explicit confirmation required. Material edits invalidate affected approvals; provider outcomes remain pending until confirmed.') returning id into proposal;
 end if;
 insert into public.chat_messages(tenant_id,conversation_id,actor_id,role,body,evidence) values(t,chat,auth.uid(),'assistant',left(body,8000),jsonb_build_object('campaignId',c.id,'revisions',revisions,'lineage',c.lineage));
 perform private.reconcile_budget(t,budget,800);return coalesce(proposal,op);
end $function$;

-- public.decide_chat_proposal, as the database has it now, refusing a removed email.
CREATE OR REPLACE FUNCTION public.decide_chat_proposal(t uuid, proposal uuid, expected_hash text, decision text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.chat_proposals;c public.campaigns;input jsonb;
begin
 perform private.require_member(t);perform 1 from public.tenants where id=t for update;
 select * into p from public.chat_proposals where id=proposal and tenant_id=t for update;
 if p.id is null or not private.chat_visible(t,p.conversation_id) or p.actor_id<>auth.uid() then raise exception 'Only proposing actor may confirm or reject' using errcode='42501';end if;
 if p.payload_hash is distinct from expected_hash or decision is null or decision not in ('confirmed','rejected') then raise exception 'Unseen proposal payload' using errcode='PT409';end if;
 if p.status=decision then return;end if;
 if p.status<>'pending' or p.expires_at<=now() then raise exception 'Proposal expired; ask again for current confirmation' using errcode='PT409';end if;
 if decision='rejected' then update public.chat_proposals set status='rejected' where id=p.id;return;end if;
 select * into c from public.campaigns where id=p.campaign_id and tenant_id=t for update;
 if p.target_revisions is distinct from jsonb_build_object('calendar',c.calendar_revision,'copy',c.copy_revision,'design',c.design_revision,'delivery',c.delivery_revision) then raise exception 'Target changed; request a new proposal' using errcode='PT409';end if;
 input:=jsonb_build_object('title',c.title,'goal',c.goal,'channel',c.channel,'planned_at',c.planned_at,'audience_id',c.audience_id,'product_id',c.product_id,'offer_id',c.offer_id,'reference_notes',c.reference_notes);
 if p.kind='edit_goal' then perform public.save_campaign(t,c.id,c.calendar_revision,input||p.payload);
 elsif p.kind='select_reference' then
  if not exists(select 1 from public.competitor_emails e where e.id=(p.payload->>'emailId')::uuid and e.removed_at is null and private.capture_access(e.capture_id)) then raise exception 'Reference visibility changed' using errcode='42501';end if;
  perform public.save_campaign(t,c.id,c.calendar_revision,input||jsonb_build_object('reference_notes','Structure evidence email '||(p.payload->>'emailId')||'; no competitor wording reused.'));
 elsif p.kind='schedule' then perform public.enqueue_delivery(t,(p.payload->>'packageId')::uuid,c.delivery_revision);
 elsif p.kind='cancel' then perform public.enqueue_cancel(t,c.id,c.delivery_revision);
 elsif p.kind='request_assignment' then
  perform private.require_member(t,true);
  if c.copy_state<>'approved' then raise exception 'Approved copy required for assignment request' using errcode='23514';end if;
  insert into public.assignment_requests(tenant_id,campaign_id,requested_by) values(t,c.id,auth.uid());
 end if;
 update public.chat_proposals set status='confirmed',confirmed_at=now() where id=p.id;
 insert into public.campaign_events(tenant_id,campaign_id,actor_id,action,detail) values(t,c.id,auth.uid(),'gros_confirmed_'||p.kind,jsonb_build_object('proposalId',p.id,'payloadHash',p.payload_hash));
end $function$;

-- public.create_email_build, as the database has it now, refusing a removed email.
CREATE OR REPLACE FUNCTION public.create_email_build(t uuid, run uuid, slot integer, mode text DEFAULT 'scratch'::text, reference uuid DEFAULT NULL::uuid, upload uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.strategy_runs;
  zone text;
  day date;
  build uuid;
  key uuid;
begin
  -- require_member locks the workspace row (tenant first), then the run.
  perform private.require_member(t, true);
  if mode is null or mode not in ('copy', 'remix', 'scratch') then
    raise exception 'Choose Copy, Remix or Scratch' using errcode = '22023', hint = 'build_mode_unknown';
  end if;
  if create_email_build.reference is not null and mode = 'scratch' then
    raise exception 'Choose Copy or Remix for an inspiration email' using errcode = '22023', hint = 'build_mode_reference';
  end if;
  -- DES-ENGINE-003b: an upload of this workspace, read and ready, copied only.
  if create_email_build.upload is not null and create_email_build.reference is not null then
    raise exception 'Choose an inspiration email or one of your own' using errcode = '22023', hint = 'build_upload_reference';
  end if;
  if create_email_build.upload is not null and mode <> 'copy' then
    raise exception 'Your own emails are copied' using errcode = '22023', hint = 'build_mode_upload';
  end if;
  if create_email_build.upload is not null and not exists (
    select 1 from public.email_uploads u
    where u.id = create_email_build.upload and u.tenant_id = t and u.state = 'ready'
  ) then
    raise exception 'This email of yours is not one you can use' using errcode = '22023', hint = 'build_upload_unknown';
  end if;
  -- Under the workspace lock: following and hiding a brand take it too.
  if create_email_build.reference is not null and not exists (
    select 1 from public.competitor_emails e
      join public.competitor_subscriptions s
        on s.capture_id = e.capture_id and s.tenant_id = t and s.active
    where e.id = create_email_build.reference
      and e.removed_at is null
      and not exists (select 1 from public.competitor_hidden h
                      where h.tenant_id = t and h.capture_id = e.capture_id)
  ) then
    raise exception 'This inspiration email is not one you can use' using errcode = '22023', hint = 'build_reference_unknown';
  end if;
  select * into r from public.strategy_runs s where s.id = run and s.tenant_id = t for update;
  if not found then raise exception 'Plan unavailable' using errcode = '42501'; end if;
  if r.state <> 'planned' then
    raise exception 'This plan is not ready yet' using errcode = 'PT409';
  end if;
  -- Only the latest plan: an older one (an old tab) has been replaced.
  if exists (select 1 from public.strategy_runs s
             where s.tenant_id = t and s.created_at > r.created_at) then
    raise exception 'This plan has been replaced; use the latest plan' using errcode = 'PT409';
  end if;
  if slot is null or slot < 0 or slot >= jsonb_array_length(coalesce(r.plan->'slots', '[]'::jsonb)) then
    raise exception 'This plan has no such email' using errcode = '22023';
  end if;
  if mode <> 'scratch' and r.plan->'slots'->slot->>'format' = 'text' then
    raise exception 'A text email is written, not copied or remixed' using errcode = '22023', hint = 'build_mode_text';
  end if;
  select timezone into zone from public.tenants where id = t;
  begin
    day := (r.plan->'slots'->slot->>'date')::date;
  exception when others then
    raise exception 'This planned email has no day' using errcode = '22023';
  end;
  if day is null then
    raise exception 'This planned email has no day' using errcode = '22023';
  end if;
  if day < (now() at time zone coalesce(zone, 'UTC'))::date then
    raise exception 'This email''s day has passed' using errcode = 'PT409';
  end if;
  select b.id into build from public.email_builds b
    where b.run_id = run and b.slot = create_email_build.slot
      and b.state in ('build_queued', 'push_queued', 'drafted');
  if found then return build; end if;
  if (select count(*) from public.email_builds b
      where b.run_id = run and b.slot = create_email_build.slot and b.state = 'failed') >= 5 then
    raise exception 'This email failed 5 times; plan again' using errcode = 'PT409';
  end if;
  -- A failed build that reached the push may have made a draft already:
  -- its key is kept, so a new push returns (and updates) that draft.
  select b.push_key into key from public.email_builds b
    where b.run_id = run and b.slot = create_email_build.slot
      and b.state = 'failed' and b.email is not null
    order by b.created_at desc limit 1;
  insert into public.email_builds (tenant_id, run_id, slot, push_key, created_by, mode, reference_id, upload_id)
    values (t, run, create_email_build.slot, coalesce(key, gen_random_uuid()), auth.uid(),
      create_email_build.mode, create_email_build.reference, create_email_build.upload)
    returning id into build;
  return build;
end $function$;

-- private.email_usable, as the database has it now, refusing a removed email.
CREATE OR REPLACE FUNCTION private.email_usable(t uuid, message uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.competitor_emails e
    where e.inbox_message_id = message
      and e.removed_at is null
      and not exists (select 1 from public.competitor_hidden h where h.tenant_id = t and h.capture_id = e.capture_id)
      and (exists (select 1 from public.competitor_subscriptions s
                   where s.tenant_id = t and s.capture_id = e.capture_id and s.active)
           or (e.synthetic and exists (select 1 from public.brand_profiles p where p.tenant_id = t and p.synthetic))))
$function$;

-- private.library_block_emails, as the database has it now, refusing a removed email.
CREATE OR REPLACE FUNCTION private.library_block_emails(t uuid, b public.library_blocks)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'message', x.inbox_message_id, 'external_id', x.external_id,
      'synthetic', x.synthetic) order by x.first desc, x.id), '[]'::jsonb)
  from (select y.* from (
          select distinct on (e.id) e.id, e.inbox_message_id, e.external_id, e.synthetic,
            e.inbox_message_id is not distinct from b.geometry_message as first
          from public.library_block_sources s join public.competitor_emails e on e.inbox_message_id = s.inbox_message_id
          where b.tenant_id is null and s.block_id = b.id and e.removed_at is null
            and private.email_usable(t, s.inbox_message_id)
          order by e.id) y
        -- The geometry's email first, then the rest: the cut keeps it.
        order by y.first desc, y.id
        limit 20) x
$function$;

-- private.inbox_asset_access, as the database has it now, refusing a removed email.
CREATE OR REPLACE FUNCTION private.inbox_asset_access(object_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.is_operator()
    or exists (select 1 from public.competitor_emails e
      where e.screenshot_path = object_name and e.removed_at is null
        and private.capture_access(e.capture_id))
$function$;
