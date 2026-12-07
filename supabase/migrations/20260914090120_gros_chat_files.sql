-- GROS-CHAT-013: private chat attachments. Storage is service-only; every
-- download, binding and model read is authorized through scoped RPCs.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('gros-chat-files','gros-chat-files',false,3145728,array['image/png','image/jpeg','image/webp','application/pdf','text/plain','text/csv','text/tab-separated-values'])
on conflict(id) do nothing;
create table public.gros_chat_files (
 id uuid primary key,tenant_id uuid not null references public.tenants(id),actor_id uuid not null references public.profiles(id),
 turn_id uuid references public.gros_turns(id),name text not null check(length(name) between 1 and 200),
 path text not null unique,media_type text not null check(media_type in ('image/png','image/jpeg','image/webp','application/pdf','text/plain','text/csv','text/tab-separated-values')),
 bytes integer not null check(bytes between 1 and 3145728),pages integer check(pages between 1 and 20),
 created_at timestamptz not null default now(),deleted_at timestamptz,
 check((media_type='application/pdf')=(pages is not null))
);
alter table public.gros_chat_files enable row level security;
revoke all on public.gros_chat_files from public,anon,authenticated;
create index gros_files_turn on public.gros_chat_files(turn_id);
create index gros_files_actor on public.gros_chat_files(tenant_id,actor_id,created_at);

create function public.register_gros_file(t uuid,file uuid,name text,extension text,media_type text,bytes integer,pages integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p text;
begin
 perform private.require_member(t);
 if file is null or name is null or length(name) not between 1 and 200 or extension is null or extension not in ('png','jpg','webp','pdf','csv','tsv','txt','md','json','html')
 then raise exception 'Invalid file' using errcode='23514';end if;
 if (select count(*) from public.gros_chat_files f where f.tenant_id=t and f.actor_id=auth.uid() and f.created_at>now()-interval '1 minute')>=10
 or (select count(*) from public.gros_chat_files f where f.tenant_id=t and f.actor_id=auth.uid() and f.created_at>now()-interval '1 day')>=100
 then raise exception 'Upload limit reached; try again later' using errcode='23514';end if;
 p:=t::text||'/'||auth.uid()::text||'/'||file::text||'.'||extension;
 insert into public.gros_chat_files(id,tenant_id,actor_id,name,path,media_type,bytes,pages)
 values(file,t,auth.uid(),register_gros_file.name,p,register_gros_file.media_type,register_gros_file.bytes,register_gros_file.pages);
 return jsonb_build_object('id',file,'name',name,'mediaType',media_type,'bytes',bytes);
end $$;

create function public.gros_file_access(t uuid,file uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare f public.gros_chat_files;
begin
 if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501';end if;
 select * into f from public.gros_chat_files where tenant_id=t and id=file and deleted_at is null;
 if not found or not ((f.turn_id is null and f.actor_id=auth.uid()) or exists(select 1 from public.gros_turns g where g.id=f.turn_id and g.tenant_id=t and private.chat_visible(t,g.conversation_id)))
 then raise exception 'File unavailable' using errcode='42501';end if;
 return jsonb_build_object('id',f.id,'name',f.name,'path',f.path,'mediaType',f.media_type,'bytes',f.bytes,'pages',f.pages);
end $$;

create function public.discard_gros_file(t uuid,file uuid) returns text language plpgsql security definer set search_path='' as $$
declare p text;
begin
 perform private.require_member(t);
 update public.gros_chat_files set deleted_at=now() where tenant_id=t and id=file and actor_id=auth.uid() and turn_id is null returning path into p;
 return p;
end $$;

create function public.begin_gros_turn_with_files(t uuid,request uuid,question text,files uuid[],chat uuid default null,campaign uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb;prior uuid;g public.gros_turns;
begin
 perform private.require_member(t);
 if files is null or cardinality(files) not between 1 and 5 or cardinality(files)<>(select count(distinct x) from unnest(files) x)
 then raise exception 'Choose up to five files' using errcode='23514';end if;
 select id into prior from public.gros_turns where tenant_id=t and actor_id=auth.uid() and request_id=request;
 if (select count(*) from public.gros_chat_files f where f.id=any(files) and f.tenant_id=t and f.actor_id=auth.uid() and f.deleted_at is null
 and (f.turn_id is null or f.turn_id=prior))<>cardinality(files) then raise exception 'A file is unavailable' using errcode='42501';end if;
 if (select sum(f.bytes) from public.gros_chat_files f where f.id=any(files))>6291456 then raise exception 'Use at most 6 MB of attachments' using errcode='23514';end if;
 if prior is not null and (select array_agg(f.id order by f.id) from public.gros_chat_files f where f.turn_id=prior) is distinct from (select array_agg(x order by x) from unnest(files) x)
 then raise exception 'This request already used different files' using errcode='PT409';end if;
 r:=public.begin_gros_turn(t,request,question,chat,campaign);
 select * into g from public.gros_turns where id=(r->>'id')::uuid;
 update public.gros_chat_files set turn_id=g.id where tenant_id=t and id=any(files) and turn_id is null;
 update public.chat_messages m set evidence=coalesce(m.evidence,'{}')||jsonb_build_object('files',(
 select jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'mediaType',f.media_type,'bytes',f.bytes) order by f.created_at,f.id) from public.gros_chat_files f where f.turn_id=g.id))
 where m.id=(select u.id from public.chat_messages u where u.tenant_id=t and u.conversation_id=g.conversation_id and u.role='user'
 and u.message_index<(select a.message_index from public.chat_messages a where a.id=g.answer_id) order by u.message_index desc limit 1);
 return r;
end $$;

alter function public.claim_gros_turn(uuid) rename to claim_gros_turn_base;
create function public.claim_gros_turn(turn uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb;
begin
 perform private.require_service();
 r:=public.claim_gros_turn_base(turn);
 if r is null then return null;end if;
 return r||jsonb_build_object('hasFiles',exists(select 1 from public.gros_chat_files f join public.gros_turns g on g.id=f.turn_id
 where f.tenant_id=(r->>'tenant')::uuid and g.conversation_id=(r->>'chat')::uuid and g.created_at<=(select created_at from public.gros_turns where id=turn) and f.deleted_at is null));
end $$;

create function public.gros_turn_files(turn uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g public.gros_turns;
begin
 perform private.require_service();
 select * into g from public.gros_turns where id=turn;
 if not found then return '[]';end if;
 return (select coalesce(jsonb_agg(x.item order by x.is_current desc,x.created_at desc),'[]') from (
 select jsonb_build_object('id',f.id,'name',f.name,'path',f.path,'mediaType',f.media_type,'bytes',f.bytes,'pages',f.pages,'current',f.turn_id=turn) as item,
 f.turn_id=turn as is_current,f.created_at from public.gros_chat_files f join public.gros_turns previous on previous.id=f.turn_id
 where f.tenant_id=g.tenant_id and previous.conversation_id=g.conversation_id and previous.created_at<=g.created_at and f.deleted_at is null
 order by (f.turn_id=turn) desc,f.created_at desc limit 20) x);
end $$;

create function public.gros_file_for_turn(t uuid,chat uuid,file uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.require_service();
 return (select jsonb_build_object('id',f.id,'name',f.name,'path',f.path,'mediaType',f.media_type,'bytes',f.bytes,'pages',f.pages)
 from public.gros_chat_files f join public.gros_turns g on g.id=f.turn_id where f.tenant_id=t and f.id=file and g.conversation_id=chat and f.deleted_at is null);
end $$;
revoke all on function public.register_gros_file(uuid,uuid,text,text,text,integer,integer),public.gros_file_access(uuid,uuid),public.discard_gros_file(uuid,uuid),
 public.begin_gros_turn_with_files(uuid,uuid,text,uuid[],uuid,uuid) from public,anon;
grant execute on function public.register_gros_file(uuid,uuid,text,text,text,integer,integer),public.gros_file_access(uuid,uuid),public.discard_gros_file(uuid,uuid),
 public.begin_gros_turn_with_files(uuid,uuid,text,uuid[],uuid,uuid) to authenticated;
revoke all on function public.claim_gros_turn(uuid),public.claim_gros_turn_base(uuid),public.gros_turn_files(uuid),public.gros_file_for_turn(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_gros_turn(uuid),public.claim_gros_turn_base(uuid),public.gros_turn_files(uuid),public.gros_file_for_turn(uuid,uuid,uuid) to service_role;
