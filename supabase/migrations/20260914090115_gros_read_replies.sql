-- GROS-CHAT-010: atomic, idempotent conversation replies. No campaign effects.
-- Text/evidence are display data, never authority for a campaign command.
create unique index gros_read_reply_request on public.chat_messages
 (tenant_id, actor_id, (evidence->>'request'))
 where role='assistant' and evidence->>'source'='workspace_read';
create index gros_read_reply_actor_time on public.chat_messages(tenant_id,actor_id,created_at)
 where role='user';

create or replace function public.save_gros_read_reply(
 t uuid, request uuid, question text, answer text, title text, chat uuid default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare conv public.conversations; existing uuid;
begin
 perform private.require_member(t);
 if request is null or question is null or length(btrim(question)) not between 1 and 5000
 or answer is null or length(answer) not between 1 and 8000
 or title is null or length(btrim(title)) not between 1 and 200 then
  raise exception 'Validated question and answer required' using errcode='23514';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gros-read:'||t::text||auth.uid()::text,0));
 select m.conversation_id into existing from public.chat_messages m
 where m.tenant_id=t and m.actor_id=auth.uid() and m.role='assistant'
 and m.evidence->>'source'='workspace_read' and m.evidence->>'request'=request::text;
 if existing is not null then
  if not private.chat_visible(t,existing) then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  return existing;
 end if;
 if (select count(*) from public.chat_messages m where m.tenant_id=t and m.actor_id=auth.uid()
   and m.role='user' and m.created_at>now()-interval '1 minute')>=120 then
  raise exception 'Please wait a minute before sending another question' using errcode='23514';
 end if;
 if chat is null then
  insert into public.conversations(tenant_id,creator_id,title,visibility)
  values(t,auth.uid(),btrim(title),'private') returning * into conv;
 else
  if not private.chat_visible(t,chat) then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  select * into conv from public.conversations c where c.id=chat and c.tenant_id=t for update;
  if conv.status<>'active' then raise exception 'Conversation is archived' using errcode='23514'; end if;
 end if;
 insert into public.chat_messages(tenant_id,conversation_id,actor_id,role,body,synthetic)
 values(t,conv.id,auth.uid(),'user',btrim(question),false);
 insert into public.chat_messages(tenant_id,conversation_id,actor_id,role,body,synthetic,evidence)
 values(t,conv.id,auth.uid(),'assistant',answer,false,jsonb_build_object('source','workspace_read','request',request));
 return conv.id;
end $$;
revoke all on function public.save_gros_read_reply(uuid,uuid,text,text,text,uuid) from public,anon;
grant execute on function public.save_gros_read_reply(uuid,uuid,text,text,text,uuid) to authenticated;
