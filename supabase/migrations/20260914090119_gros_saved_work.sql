-- GROS-CHAT-013. Saved proposals are display/editable work. Only an owner's
-- version-bound confirmation can enqueue a draft job; no sending authority.
create table public.gros_work_items (
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id),
 conversation_id uuid not null,source_turn uuid not null unique references public.gros_turns(id),
 actor_id uuid not null references public.profiles(id),
 proposal jsonb not null check(jsonb_typeof(proposal)='object' and octet_length(proposal::text)<=90000),
 revision integer not null default 1 check(revision>0),
 status text not null default 'draft' check(status in ('draft','queued','running','succeeded','blocked','unknown')),
 confirmed_by uuid references public.profiles(id),confirmed_revision integer,
 checkpoint jsonb not null default '{}' check(jsonb_typeof(checkpoint)='object' and octet_length(checkpoint::text)<=16000),
 progress text not null default 'Ready to review' check(length(progress)<=500),
 lease_token uuid,lease_until timestamptz,attempts integer not null default 0 check(attempts between 0 and 4),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(tenant_id,id),foreign key(tenant_id,conversation_id) references public.conversations(tenant_id,id)
);
create table public.gros_work_versions (
 tenant_id uuid not null,work_id uuid not null,revision integer not null,
 proposal jsonb not null,actor_id uuid not null references public.profiles(id),created_at timestamptz not null default now(),
 primary key(work_id,revision),foreign key(tenant_id,work_id) references public.gros_work_items(tenant_id,id)
);
alter table public.gros_work_items enable row level security;
alter table public.gros_work_versions enable row level security;
create policy visible on public.gros_work_items for select to authenticated using(private.chat_visible(tenant_id,conversation_id));
create policy visible on public.gros_work_versions for select to authenticated using(exists(
 select 1 from public.gros_work_items w where w.tenant_id=gros_work_versions.tenant_id and w.id=work_id and private.chat_visible(w.tenant_id,w.conversation_id)));
revoke all on public.gros_work_items,public.gros_work_versions from public,anon,authenticated;
grant select on public.gros_work_items,public.gros_work_versions to authenticated;
create index gros_work_tenant on public.gros_work_items(tenant_id,updated_at desc);
create index gros_work_chat on public.gros_work_items(tenant_id,conversation_id);

create function private.valid_gros_work(p jsonb) returns boolean language sql immutable set search_path='' as $$
 select p is not null and jsonb_typeof(p)='object' and octet_length(p::text)<=90000
 and p->>'kind' in ('campaign','flow','segment','email','form','calendar','audit','report')
 and length(p->>'title') between 2 and 160 and length(p->>'summary') between 1 and 600
 and length(p->>'content') between 1 and 16000 and jsonb_typeof(p->'steps')='array'
 and jsonb_array_length(p->'steps')<=8;
$$;

create function public.save_gros_work_proposal(turn uuid,lease uuid,proposal jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g public.gros_turns;w public.gros_work_items;
begin
 perform private.require_service();
 perform 1 from public.tenants where id=(select leased_turn.tenant_id from public.gros_turns leased_turn where leased_turn.id=turn) for share;
 select * into g from public.gros_turns where id=turn for update;
 if not found or g.status<>'running' or g.lease_token is distinct from lease or g.lease_until<=now()
 then raise exception 'Lease expired' using errcode='PT409';end if;
 if not coalesce(private.valid_gros_work(proposal),false) then raise exception 'Invalid saved work' using errcode='23514';end if;
 select * into w from public.gros_work_items where source_turn=turn;
 if not found then
  insert into public.gros_work_items(tenant_id,conversation_id,source_turn,actor_id,proposal)
  values(g.tenant_id,g.conversation_id,g.id,g.actor_id,save_gros_work_proposal.proposal) returning * into w;
  insert into public.gros_work_versions values(w.tenant_id,w.id,1,w.proposal,g.actor_id,now());
 end if;
 return jsonb_build_object('id',w.id,'kind',w.proposal->>'kind','title',w.proposal->>'title');
end $$;

create function public.edit_gros_work(t uuid,work uuid,expected integer,proposal jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare w public.gros_work_items;
begin
 perform private.require_member(t,true);
 select * into w from public.gros_work_items where tenant_id=t and id=work for update;
 if not found or not private.chat_visible(t,w.conversation_id) then raise exception 'Work unavailable' using errcode='42501';end if;
 if w.revision is distinct from expected or w.status not in ('draft','blocked') or coalesce(jsonb_array_length(w.checkpoint->'results'),0)>0 then raise exception 'This work changed or has already been submitted' using errcode='PT409';end if;
 if not coalesce(private.valid_gros_work(proposal),false) then raise exception 'Invalid saved work' using errcode='23514';end if;
 update public.gros_work_items set proposal=edit_gros_work.proposal,revision=revision+1,status='draft',progress='Ready to review',
 confirmed_by=null,confirmed_revision=null,checkpoint='{}',attempts=0,updated_at=now() where id=w.id returning * into w;
 insert into public.gros_work_versions values(t,w.id,w.revision,w.proposal,auth.uid(),now());
end $$;

create function public.confirm_gros_work(t uuid,work uuid,expected integer) returns void
language plpgsql security definer set search_path='' as $$
declare w public.gros_work_items;
begin
 perform private.require_member(t,true);
 select * into w from public.gros_work_items where tenant_id=t and id=work for update;
 if not found or not private.chat_visible(t,w.conversation_id) then raise exception 'Work unavailable' using errcode='42501';end if;
 if w.revision is distinct from expected then raise exception 'This work changed; review the latest version' using errcode='PT409';end if;
 if w.status in ('queued','running','succeeded','unknown') then return;end if;
 if coalesce(jsonb_array_length(w.checkpoint->'results'),0)>0 then raise exception 'Review the existing drafts before creating another copy' using errcode='PT409';end if;
 if jsonb_array_length(w.proposal->'steps')=0 then raise exception 'This work has no draft creation steps' using errcode='23514';end if;
 update public.gros_work_items set status='queued',progress='Draft creation queued',confirmed_by=auth.uid(),confirmed_revision=revision,
 checkpoint='{}',attempts=0,updated_at=now() where id=w.id;
end $$;

create function public.claim_gros_work(work uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare w public.gros_work_items;
begin
 perform private.require_service();
 perform 1 from public.tenants where id=(select x.tenant_id from public.gros_work_items x where x.id=work) for share;
 select * into w from public.gros_work_items where id=work for update;
 if not found or w.status not in ('queued','running') or (w.status='running' and w.lease_until>now()) then return null;end if;
 if coalesce((w.checkpoint->>'inFlight')::boolean,false) then
  update public.gros_work_items set status='unknown',progress='A draft request may have completed. Check Klaviyo before making another copy.',lease_token=null,lease_until=null,updated_at=now() where id=w.id;return null;
 end if;
 if w.attempts>=4 or w.confirmed_revision is distinct from w.revision or not exists(
  select 1 from public.tenant_memberships m join public.tenants tn on tn.id=m.tenant_id
  where m.tenant_id=w.tenant_id and m.profile_id=w.confirmed_by and m.role='owner' and m.status='active' and tn.status='active')
  or not exists(select 1 from public.conversations c where c.tenant_id=w.tenant_id and c.id=w.conversation_id and c.status='active'
   and (c.creator_id=w.confirmed_by or c.visibility='shared')) then
  update public.gros_work_items set status='blocked',progress='Owner authorization is no longer valid',lease_token=null,lease_until=null,updated_at=now() where id=w.id;return null;
 end if;
 update public.gros_work_items set status='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=now()+interval '125 seconds',updated_at=now()
 where id=w.id returning * into w;
 return jsonb_build_object('id',w.id,'tenant',w.tenant_id,'proposal',w.proposal,'checkpoint',w.checkpoint,'lease',w.lease_token);
end $$;

create function public.save_gros_work_progress(work uuid,lease uuid,checkpoint jsonb,state text,progress text) returns void
language plpgsql security definer set search_path='' as $$
declare w public.gros_work_items;
begin
 perform private.require_service();
 if checkpoint is null or jsonb_typeof(checkpoint)<>'object' or octet_length(checkpoint::text)>16000 or state not in ('queued','running','succeeded','blocked','unknown')
 or progress is null or length(progress)>500 then raise exception 'Invalid progress' using errcode='23514';end if;
 perform 1 from public.tenants where id=(select x.tenant_id from public.gros_work_items x where x.id=work) for share;
 select * into w from public.gros_work_items where id=work for update;
 if not found or w.status<>'running' or w.lease_token is distinct from lease or w.lease_until<=now() then raise exception 'Lease expired' using errcode='PT409';end if;
 if not exists(select 1 from public.tenant_memberships m join public.tenants tn on tn.id=m.tenant_id where m.tenant_id=w.tenant_id and m.profile_id=w.confirmed_by and m.role='owner' and m.status='active' and tn.status='active')
 then raise exception 'Owner authorization expired' using errcode='42501';end if;
 update public.gros_work_items set checkpoint=save_gros_work_progress.checkpoint,status=state,progress=save_gros_work_progress.progress,
 lease_token=case when state='running' then lease_token else null end,lease_until=case when state='running' then lease_until else null end,updated_at=now() where id=w.id;
end $$;

create function public.gros_work_status(t uuid,work uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare w public.gros_work_items;
begin
 if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501';end if;
 select * into w from public.gros_work_items where tenant_id=t and id=work;
 if not found or not private.chat_visible(t,w.conversation_id) then raise exception 'Work unavailable' using errcode='42501';end if;
 return jsonb_build_object('id',w.id,'chat',w.conversation_id,'revision',w.revision,'proposal',w.proposal,'status',w.status,
 'progress',w.progress,'updatedAt',w.updated_at,'results',coalesce(w.checkpoint->'results','[]'::jsonb),
 'canResume',w.confirmed_by=auth.uid() and (w.status='queued' or (w.status='running' and w.lease_until<now())),
 'versions',(select coalesce(jsonb_agg(jsonb_build_object('revision',v.revision,'createdAt',v.created_at) order by v.revision desc),'[]')
 from public.gros_work_versions v where v.work_id=w.id));
end $$;

create function public.gros_work_list(t uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(x.item order by x.updated_at desc),'[]') from (
 select jsonb_build_object('id',w.id,'kind',w.proposal->>'kind','title',w.proposal->>'title','summary',w.proposal->>'summary','status',w.status,'updatedAt',w.updated_at) as item,w.updated_at
 from public.gros_work_items w where w.tenant_id=t and private.chat_visible(t,w.conversation_id) order by w.updated_at desc limit 60) x);
end $$;

create function public.gros_work_version(t uuid,work uuid,version integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_active_member(t) or not exists(select 1 from public.gros_work_items w where w.tenant_id=t and w.id=work and private.chat_visible(t,w.conversation_id))
 then raise exception 'Work unavailable' using errcode='42501';end if;
 return (select v.proposal from public.gros_work_versions v where v.tenant_id=t and v.work_id=work and v.revision=version);
end $$;

create function public.gros_work_for_turn(t uuid,work uuid,chat uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.require_service();
 return (select jsonb_build_object('id',w.id,'revision',w.revision,'proposal',w.proposal,'status',w.status,'results',coalesce(w.checkpoint->'results','[]'))
 from public.gros_work_items w where w.tenant_id=t and w.id=work and w.conversation_id=chat);
end $$;

revoke all on function public.save_gros_work_proposal(uuid,uuid,jsonb),public.claim_gros_work(uuid),
 public.save_gros_work_progress(uuid,uuid,jsonb,text,text),public.gros_work_for_turn(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.save_gros_work_proposal(uuid,uuid,jsonb),public.claim_gros_work(uuid),
 public.save_gros_work_progress(uuid,uuid,jsonb,text,text),public.gros_work_for_turn(uuid,uuid,uuid) to service_role;
revoke all on function public.edit_gros_work(uuid,uuid,integer,jsonb),public.confirm_gros_work(uuid,uuid,integer),public.gros_work_status(uuid,uuid),
 public.gros_work_list(uuid),public.gros_work_version(uuid,uuid,integer) from public,anon;
grant execute on function public.edit_gros_work(uuid,uuid,integer,jsonb),public.confirm_gros_work(uuid,uuid,integer),public.gros_work_status(uuid,uuid),
 public.gros_work_list(uuid),public.gros_work_version(uuid,uuid,integer) to authenticated;
