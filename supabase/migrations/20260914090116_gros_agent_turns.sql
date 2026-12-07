-- GROS-CHAT-011: private, idempotent, leased assistant work. No provider writes.
create table public.gros_turns (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
 conversation_id uuid not null, actor_id uuid not null references public.profiles(id), request_id uuid not null,
 campaign_id uuid, question text not null check(length(question) between 1 and 5000),
 status text not null default 'queued' check(status in ('queued','running','succeeded','failed')),
 progress text not null default 'Reading your question', checkpoint jsonb not null default '{}',
 lease_token uuid, lease_until timestamptz, attempts integer not null default 0 check(attempts between 0 and 4),
 answer_id uuid not null references public.chat_messages(id), created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), unique(tenant_id,actor_id,request_id),
 foreign key(tenant_id,conversation_id) references public.conversations(tenant_id,id),
 foreign key(tenant_id,campaign_id) references public.campaigns(tenant_id,id),
 check(octet_length(checkpoint::text)<=180000)
);
alter table public.gros_turns enable row level security;
create policy visible on public.gros_turns for select to authenticated
 using(private.chat_visible(tenant_id,conversation_id));
revoke all on public.gros_turns from public,anon,authenticated;
grant select on public.gros_turns to authenticated;
grant select,update on public.gros_turns to service_role;
create index gros_turns_chat on public.gros_turns(tenant_id,conversation_id,created_at desc);

create function public.begin_gros_turn(t uuid, request uuid, question text, chat uuid default null, campaign uuid default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare conv public.conversations; prior public.gros_turns; tid uuid:=gen_random_uuid(); aid uuid;
begin
 perform private.require_member(t);
 if request is null or question is null or length(btrim(question)) not between 1 and 5000 then
  raise exception 'A question of up to 5000 characters is required' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended('gros-turn:'||t::text||auth.uid()::text,0));
 select * into prior from public.gros_turns g where g.tenant_id=t and g.actor_id=auth.uid() and g.request_id=request;
 if found then
  if not private.chat_visible(t,prior.conversation_id) then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  return jsonb_build_object('id',prior.id,'chat',prior.conversation_id); end if;
 if (select count(*) from public.gros_turns g where g.tenant_id=t and g.actor_id=auth.uid() and g.created_at>now()-interval '1 minute')>=6 then
  raise exception 'Wait a minute before asking another question' using errcode='23514'; end if;
 if campaign is not null and not exists(select 1 from public.campaigns c where c.tenant_id=t and c.id=campaign and c.superseded_by_plan is null) then
  raise exception 'Campaign unavailable' using errcode='42501'; end if;
 if chat is null then
  insert into public.conversations(tenant_id,creator_id,title,visibility) values(t,auth.uid(),left(btrim(question),80),'private') returning * into conv;
 else
  if not private.chat_visible(t,chat) then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  select * into conv from public.conversations c where c.tenant_id=t and c.id=chat for update;
  if conv.status<>'active' then raise exception 'Conversation archived' using errcode='23514'; end if;
 end if;
 if exists(select 1 from public.gros_turns g where g.tenant_id=t and g.conversation_id=conv.id and g.status in ('queued','running') and g.updated_at>now()-interval '5 minutes') then
  raise exception 'Let the current reply finish first' using errcode='23514'; end if;
 insert into public.chat_messages(tenant_id,conversation_id,actor_id,role,body,synthetic)
 values(t,conv.id,auth.uid(),'user',btrim(question),false);
 insert into public.chat_messages(tenant_id,conversation_id,actor_id,role,body,synthetic,evidence)
 values(t,conv.id,auth.uid(),'assistant','Reading your question…',false,jsonb_build_object('source','gros_agent','turn',tid)) returning id into aid;
 insert into public.gros_turns(id,tenant_id,conversation_id,actor_id,request_id,campaign_id,question,answer_id)
 values(tid,t,conv.id,auth.uid(),request,campaign,btrim(question),aid);
 return jsonb_build_object('id',tid,'chat',conv.id);
end $$;

create function public.gros_turn_status(t uuid, turn uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g public.gros_turns;
begin
 -- PostgREST executes STABLE RPCs in a read-only transaction. The mutation
 -- guard locks tenants; status reads use the same membership predicate only.
 if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501'; end if;
 select * into g from public.gros_turns where tenant_id=t and id=turn;
 if not found or not private.chat_visible(t,g.conversation_id) then raise exception 'Conversation unavailable' using errcode='42501'; end if;
 return jsonb_build_object('id',g.id,'chat',g.conversation_id,'status',g.status,'progress',g.progress,
 'body',(select m.body from public.chat_messages m where m.id=g.answer_id),
 'canResume',g.actor_id=auth.uid() and (g.status='queued' or (g.status='running' and g.lease_until<now())));
end $$;

create function public.claim_gros_turn(turn uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.gros_turns; history jsonb;
begin
 perform private.require_service();
 select * into g from public.gros_turns where id=turn for update;
 if not found or g.status in ('succeeded','failed') or (g.status='running' and g.lease_until>now()) then return null; end if;
 if g.attempts>=4 or not exists(select 1 from public.tenant_memberships m join public.tenants tn on tn.id=m.tenant_id
 where m.tenant_id=g.tenant_id and m.profile_id=g.actor_id and m.status='active' and tn.status='active')
 or not exists(select 1 from public.conversations c where c.id=g.conversation_id and c.tenant_id=g.tenant_id and c.status='active'
 and (c.creator_id=g.actor_id or c.visibility='shared')) then
  update public.gros_turns set status='failed',progress='This reply could not continue',lease_token=null,lease_until=null,updated_at=now() where id=g.id;
  update public.chat_messages set body='This reply could not continue. Start a new question to try again.' where id=g.answer_id;
  return null;
 end if;
 update public.gros_turns set status='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=now()+interval '125 seconds',updated_at=now()
 where id=g.id returning * into g;
 select coalesce(jsonb_agg(jsonb_build_object('role',h.role,'body',h.body) order by h.message_index),'[]') into history
 from (select m.role,m.body,m.message_index from public.chat_messages m where m.tenant_id=g.tenant_id and m.conversation_id=g.conversation_id
 and m.message_index<(select message_index from public.chat_messages where id=g.answer_id) order by m.message_index desc limit 12) h;
 return jsonb_build_object('id',g.id,'tenant',g.tenant_id,'actor',g.actor_id,'chat',g.conversation_id,'campaign',g.campaign_id,
 'question',g.question,'lease',g.lease_token,'checkpoint',g.checkpoint,'history',history);
end $$;

create function public.save_gros_turn(turn uuid, lease uuid, checkpoint jsonb, progress text, answer text default null, failed boolean default false, release boolean default false)
 returns void language plpgsql security definer set search_path='' as $$
declare g public.gros_turns;
begin
 perform private.require_service();
 if checkpoint is null or jsonb_typeof(checkpoint)<>'object' or octet_length(checkpoint::text)>180000 or progress is null or length(progress)>200
 or (answer is not null and length(answer) not between 1 and 8000) then raise exception 'Invalid assistant checkpoint' using errcode='23514'; end if;
 select * into g from public.gros_turns where id=turn for update;
 if not found or g.status<>'running' or g.lease_token is distinct from lease or g.lease_until<=now() then
  raise exception 'Assistant lease expired' using errcode='PT409'; end if;
 update public.gros_turns set checkpoint=save_gros_turn.checkpoint,progress=save_gros_turn.progress,
 status=case when failed then 'failed' when answer is not null then 'succeeded' when release then 'queued' else 'running' end,
 lease_token=case when failed or answer is not null or release then null else lease_token end,
 lease_until=case when failed or answer is not null or release then null else lease_until end,updated_at=now() where id=g.id;
 if answer is not null then update public.chat_messages set body=answer where id=g.answer_id; end if;
end $$;
revoke all on function public.begin_gros_turn(uuid,uuid,text,uuid,uuid),public.gros_turn_status(uuid,uuid),
 public.claim_gros_turn(uuid),public.save_gros_turn(uuid,uuid,jsonb,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.begin_gros_turn(uuid,uuid,text,uuid,uuid),public.gros_turn_status(uuid,uuid) to authenticated;
grant execute on function public.claim_gros_turn(uuid),public.save_gros_turn(uuid,uuid,jsonb,text,text,boolean,boolean) to service_role;
