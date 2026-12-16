-- GROS-CLONE-RUNTIME: default-off configuration and independent leased stage receipts.
create table public.figma_clone_settings (
 tenant_id uuid primary key references public.figma_brand_workspaces(tenant_id) on delete cascade,
 config jsonb not null check(jsonb_typeof(config)='object' and octet_length(config::text)<=1000000),
 updated_at timestamptz not null default now()
);
alter table public.figma_clone_settings enable row level security;
revoke all on public.figma_clone_settings from public,anon,authenticated;
grant all on public.figma_clone_settings to service_role;

create table public.figma_clone_stages (
 job_id uuid not null references public.figma_design_jobs(id) on delete cascade,
 stage_key text not null check(stage_key ~ '^[a-zA-Z0-9:_-]{1,150}$'),
 input_digest text not null check(input_digest ~ '^[a-f0-9]{64}$'),
 state text not null default 'started' check(state in('started','complete')),
 output jsonb check(output is null or octet_length(output::text)<=8000000),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 primary key(job_id,stage_key),check((state='complete')=(output is not null))
);
alter table public.figma_clone_stages enable row level security;
revoke all on public.figma_clone_stages from public,anon,authenticated,service_role;
grant select on public.figma_clone_stages to service_role;

create function public.begin_figma_clone_stage(job uuid,lease uuid,stage_key text,input_digest text) returns jsonb
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare j public.figma_design_jobs; s public.figma_clone_stages; fresh boolean;
begin
 perform private.require_service();
 select * into j from public.figma_design_jobs where id=job for update;
 if not found or j.state<>'leased' or j.lease_token is distinct from lease or j.lease_until<=now() then raise exception 'Clone lease changed' using errcode='PT409';end if;
 if not exists(select 1 from public.tenants t join public.tenant_memberships m on m.tenant_id=t.id join public.profiles p on p.id=m.profile_id and p.status='active' where t.id=j.tenant_id and t.status='active' and m.profile_id=j.actor_id and m.status='active' and m.role in('owner','admin')) then raise exception 'Clone access changed' using errcode='42501';end if;
 insert into public.figma_clone_stages(job_id,stage_key,input_digest) values(job,stage_key,input_digest) on conflict do nothing;
 fresh:=found;
 select * into s from public.figma_clone_stages where job_id=job and figma_clone_stages.stage_key=stage_key;
 if s.input_digest is distinct from input_digest then raise exception 'Clone stage input changed' using errcode='PT409';end if;
 return jsonb_build_object('fresh',fresh,'state',s.state,'output',s.output);
end $$;
create function public.finish_figma_clone_stage(job uuid,lease uuid,stage_key text,input_digest text,output jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare j public.figma_design_jobs;
begin
 perform private.require_service();
 select * into j from public.figma_design_jobs where id=job for update;
 if not found or j.state<>'leased' or j.lease_token is distinct from lease or j.lease_until<=now() then raise exception 'Clone lease changed' using errcode='PT409';end if;
 if output is null or jsonb_typeof(output)='null' then raise exception 'Clone receipt missing' using errcode='23514';end if;
 if not exists(select 1 from public.tenants t join public.tenant_memberships m on m.tenant_id=t.id join public.profiles p on p.id=m.profile_id and p.status='active' where t.id=j.tenant_id and t.status='active' and m.profile_id=j.actor_id and m.status='active' and m.role in('owner','admin')) then raise exception 'Clone access changed' using errcode='42501';end if;
 update public.figma_clone_stages set state='complete',output=finish_figma_clone_stage.output,updated_at=now() where job_id=job and figma_clone_stages.stage_key=stage_key and figma_clone_stages.input_digest=input_digest and state='started';
 if found then return true;end if;
 return exists(select 1 from public.figma_clone_stages s where s.job_id=job and s.stage_key=stage_key and s.input_digest=input_digest and s.state='complete' and s.output=finish_figma_clone_stage.output);
end $$;
revoke all on function public.begin_figma_clone_stage(uuid,uuid,text,text),public.finish_figma_clone_stage(uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.begin_figma_clone_stage(uuid,uuid,text,text),public.finish_figma_clone_stage(uuid,uuid,text,text,jsonb) to service_role;
