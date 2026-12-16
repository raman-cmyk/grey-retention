-- GROS-FIGMA-003: one Figma-first queue for all email-design producers.
create table public.figma_brand_workspaces (
 tenant_id uuid primary key references public.tenants(id),
 file_key text not null unique check(file_key ~ '^[A-Za-z0-9_-]{5,128}$'),
 plan_key text not null check(plan_key ~ '^team::[0-9]+$'),
 pages jsonb not null default '[]' check(jsonb_typeof(pages)='array'),
 archive_revision text, updated_at timestamptz not null default now()
);
alter table public.figma_brand_workspaces enable row level security;
create policy member_read on public.figma_brand_workspaces for select to authenticated using(private.is_active_member(tenant_id));
revoke all on public.figma_brand_workspaces from public,anon,authenticated;
grant select on public.figma_brand_workspaces to authenticated;
grant all on public.figma_brand_workspaces to service_role;

create table public.figma_design_jobs (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
 actor_id uuid not null references public.profiles(id), consumer_kind text not null check(consumer_kind in('reference_campaign','email_build','chat','email_rewrite')),
 consumer_id uuid not null, consumer_revision integer not null default 1 check(consumer_revision>0),
 request jsonb not null check(jsonb_typeof(request)='object' and octet_length(request::text)<=3000000),
 state text not null default 'queued' check(state in('queued','leased','ready','failed','unknown')),
 result jsonb, error text, lease_token uuid, lease_until timestamptz,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(tenant_id,consumer_kind,consumer_id,consumer_revision),unique(tenant_id,id),
 check((state='leased')=(lease_token is not null and lease_until is not null)),
 check(result is null or (jsonb_typeof(result)='object' and octet_length(result::text)<=500000))
);
alter table public.figma_design_jobs enable row level security;
create policy actor_read on public.figma_design_jobs for select to authenticated using(actor_id=auth.uid() and private.is_active_member(tenant_id));
revoke all on public.figma_design_jobs from public,anon,authenticated;
grant select on public.figma_design_jobs to authenticated;
grant all on public.figma_design_jobs to service_role;
create index figma_jobs_due on public.figma_design_jobs(created_at) where state in('queued','leased');

create function public.request_figma_design(t uuid,actor uuid,consumer text,object_id uuid,revision integer,packet jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare v uuid;
begin
 if not exists(select 1 from public.tenants x join public.tenant_memberships m on m.tenant_id=x.id join public.profiles p on p.id=m.profile_id and p.status='active' where x.id=t and x.status='active' and m.profile_id=actor and m.status='active' and m.role in('owner','admin')) then raise exception 'Design access denied' using errcode='42501';end if;
 if consumer='reference_campaign' and not exists(select 1 from public.reference_campaigns c where c.id=object_id and c.tenant_id=t and c.actor_id=actor and c.revision=revision and c.state in('capturing','generating','repairing','rendering')) then raise exception 'Campaign changed' using errcode='PT409';end if;
 if packet->'workspace'->>'tenantId' is distinct from t::text or packet->'archive'->>'tenantId' is distinct from t::text then raise exception 'Wrong brand packet' using errcode='23514';end if;
 insert into public.figma_design_jobs(tenant_id,actor_id,consumer_kind,consumer_id,consumer_revision,request) values(t,actor,consumer,object_id,revision,packet)
 on conflict(tenant_id,consumer_kind,consumer_id,consumer_revision) do nothing returning id into v;
 if v is null then select id into v from public.figma_design_jobs where tenant_id=t and consumer_kind=consumer and consumer_id=object_id and consumer_revision=revision;end if;
 return v;
end $$;
create function public.claim_figma_design(job uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare j public.figma_design_jobs;
begin
 -- A process may have written to Figma before losing its lease: never replay it blindly.
 update public.figma_design_jobs set state='unknown',lease_token=null,lease_until=null,error='Worker lease expired; reconcile Figma before retrying',updated_at=now() where state='leased' and lease_until<now();
 select f.* into j from public.figma_design_jobs f join public.tenants t on t.id=f.tenant_id and t.status='active' where f.state='queued' and (job is null or f.id=job) and exists(select 1 from public.tenant_memberships m join public.profiles p on p.id=m.profile_id and p.status='active' where m.tenant_id=f.tenant_id and m.profile_id=f.actor_id and m.status='active' and m.role in('owner','admin')) order by f.created_at limit 1 for update of f skip locked;
 if not found then return null;end if;
 update public.figma_design_jobs set state='leased',lease_token=gen_random_uuid(),lease_until=now()+interval '30 minutes',updated_at=now() where id=j.id returning * into j;
 return to_jsonb(j);
end $$;
create function public.heartbeat_figma_design(job uuid,lease uuid) returns boolean
language sql security definer set search_path='' as $$
 with changed as(update public.figma_design_jobs set lease_until=now()+interval '30 minutes',updated_at=now() where id=job and state='leased' and lease_token=lease and lease_until>now() returning id)select exists(select 1 from changed);
$$;
create function public.register_figma_workspace(t uuid,file text,plan text,page_ids jsonb,archive text default null) returns void
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
begin
 insert into public.figma_brand_workspaces(tenant_id,file_key,plan_key,pages,archive_revision) values(t,file,plan,page_ids,archive)
 on conflict(tenant_id) do update set pages=excluded.pages,archive_revision=excluded.archive_revision,updated_at=now() where figma_brand_workspaces.file_key=excluded.file_key and figma_brand_workspaces.plan_key=excluded.plan_key;
 if not found then raise exception 'Figma file binding changed' using errcode='PT409';end if;
end $$;
create function public.finish_figma_design(job uuid,lease uuid,outcome text,output jsonb) returns void
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare j public.figma_design_jobs;
begin
 select * into j from public.figma_design_jobs where id=job for update;
 if j.state='ready' and outcome='ready' and j.result=output then return;end if;
 if j.state is distinct from 'leased' or j.lease_token is distinct from lease or j.lease_until<now() then raise exception 'Job lease changed' using errcode='PT409';end if;
 if outcome not in('ready','failed','unknown') then raise exception 'Invalid outcome' using errcode='23514';end if;
 if outcome='ready' and (not exists(select 1 from public.figma_brand_workspaces w where w.tenant_id=j.tenant_id and w.file_key=output->'figma'->>'fileKey') or jsonb_typeof(output->'draft') is distinct from 'object' or length(output->'draft'->>'html') is null or length(output->'draft'->>'html')=0 or octet_length((output->'draft')::text)>60000) then raise exception 'Invalid native Figma result' using errcode='23514';end if;
 update public.figma_design_jobs set state=outcome,result=case when outcome='ready' then output else null end,error=case when outcome='ready' then null else left(coalesce(output->>'error','Design requires review'),400)end,lease_token=null,lease_until=null,updated_at=now() where id=job;
 if j.consumer_kind='reference_campaign' then
  update public.reference_campaigns set state=case when outcome='ready' then 'ready' when outcome='unknown' then 'unknown' else 'failed' end,
  draft=case when outcome='ready' then output->'draft' else draft end,
  checkpoint=checkpoint||jsonb_build_object('figma',output->'figma','figmaJob',job),
  progress=case when outcome='ready' then 'Designed in Figma · ready to review' else 'Figma design needs review' end,
  error=case when outcome='ready' then null else left(coalesce(output->>'error','Design requires review'),400)end,
  image_path=case when outcome='ready' then output->'artifacts'->>'desktopPath' else image_path end,
  phone_path=case when outcome='ready' then output->'artifacts'->>'phonePath' else phone_path end,
  lease_token=null,lease_until=null,updated_at=now()
  where id=j.consumer_id and tenant_id=j.tenant_id and actor_id=j.actor_id and revision=j.consumer_revision and state in('capturing','generating','repairing','rendering');
  if not found then raise exception 'Campaign changed before design returned' using errcode='PT409';end if;
 end if;
end $$;
revoke all on function public.request_figma_design(uuid,uuid,text,uuid,integer,jsonb),public.claim_figma_design(uuid),public.heartbeat_figma_design(uuid,uuid),public.register_figma_workspace(uuid,text,text,jsonb,text),public.finish_figma_design(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.request_figma_design(uuid,uuid,text,uuid,integer,jsonb),public.claim_figma_design(uuid),public.heartbeat_figma_design(uuid,uuid),public.register_figma_workspace(uuid,text,text,jsonb,text),public.finish_figma_design(uuid,uuid,text,jsonb) to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('figma-designs','figma-designs',false,4194304,array['image/png','image/jpeg','application/json']) on conflict(id) do nothing;
create policy own_figma_preview on storage.objects for select to authenticated using(bucket_id='figma-designs' and exists(select 1 from public.figma_design_jobs j where j.tenant_id::text=split_part(name,'/',1) and j.id::text=split_part(name,'/',2) and j.actor_id=auth.uid() and private.is_active_member(j.tenant_id)));
