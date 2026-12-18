-- GROS-CLIENT-CLAUDE. Design jobs are fulfilled outside the GROS AI worker.
create table public.client_design_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  campaign_id uuid not null unique,
  type text not null check (type in ('steal','one_message','sequence_step','onboard_brand','label_reference')),
  status text not null default 'queued' check (status in ('queued','claimed','qa_failed','awaiting_approval','needs_you','scheduled','sent')),
  send_at timestamptz,
  build_by timestamptz not null default now(),
  attempts integer not null default 0 check (attempts between 0 and 3),
  try_count integer not null default 0 check (try_count between 0 and 3),
  worker uuid references public.profiles(id),
  lease uuid,
  lease_until timestamptz,
  playbook jsonb,
  problem text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id,campaign_id) references public.reference_campaigns(tenant_id,id),
  check ((lease is null) = (lease_until is null))
);
create index client_design_work on public.client_design_jobs(tenant_id,build_by,created_at);
create table public.client_design_assets (
  job_id uuid not null references public.client_design_jobs(id),
  id uuid not null default gen_random_uuid(),
  source_url text not null,
  path text not null,
  role text not null check (role in ('catalog','generated','lifestyle')),
  product_id uuid,
  primary key (job_id,id),
  unique (job_id,source_url,role)
);
create table public.client_design_submissions (
  job_id uuid not null references public.client_design_jobs(id),
  id uuid not null default gen_random_uuid(),
  version integer not null check (version between 1 and 9),
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  design jsonb not null check (jsonb_typeof(design)='object' and octet_length(design::text)<=240000),
  qa jsonb not null check (jsonb_typeof(qa)='object'),
  playbook_version text not null,
  created_at timestamptz not null default now(),
  primary key (job_id,version),
  unique (id)
);
create table public.client_design_credentials (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  actor_id uuid not null references public.profiles(id),
  code_hash text unique,
  challenge text,
  code_expires timestamptz not null default (now()+interval '5 minutes'),
  access_hash text unique,
  access_expires timestamptz,
  refresh_hash text unique,
  refresh_expires timestamptz,
  last_seen_at timestamptz,
  revoked_at timestamptz
);
create table public.client_design_events (
  job_id uuid not null references public.client_design_jobs(id),
  id bigint generated always as identity primary key,
  event text not null,
  details jsonb not null default '{}',
  happened_at timestamptz not null default now()
);
alter table public.client_design_jobs enable row level security;
alter table public.client_design_assets enable row level security;
alter table public.client_design_submissions enable row level security;
alter table public.client_design_credentials enable row level security;
alter table public.client_design_events enable row level security;
revoke all on public.client_design_jobs,public.client_design_assets,public.client_design_submissions,public.client_design_credentials,public.client_design_events from public,anon,authenticated,service_role;
grant select on public.client_design_jobs,public.client_design_assets,public.client_design_submissions,public.client_design_credentials to service_role;
grant insert,update on public.client_design_credentials to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('client-design-assets','client-design-assets',false,3000000,array['image/jpeg','image/png','image/webp','image/gif'])
on conflict(id) do nothing;

create function private.client_design_owner(t uuid,actor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.tenant_memberships m
    join public.tenants ten on ten.id=m.tenant_id and ten.status='active'
    join public.profiles p on p.id=m.profile_id and p.status='active'
    where m.tenant_id=t and m.profile_id=actor and m.role='owner' and m.status='active'
  )
$$;
revoke all on function private.client_design_owner(uuid,uuid) from public,anon,authenticated,service_role;

alter table public.reference_campaigns drop constraint reference_campaigns_draft_check;
alter table public.reference_campaigns add constraint reference_campaigns_draft_check
  check (draft is null or (jsonb_typeof(draft)='object' and octet_length(draft::text)<=
    case when checkpoint->>'referenceEngine'='client_claude' then 120000 else 60000 end));

-- Park the campaign and create its client job within the same transaction as
-- the existing owner-authorized start or calendar submission.
create function private.park_client_design(t uuid,actor uuid,campaign uuid) returns void
language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns; planned timestamptz;
begin
  update public.reference_campaigns r
  set state='generating',progress='Waiting for your Claude design task',available_at='infinity',
      checkpoint=r.checkpoint||'{"referenceEngine":"client_claude","autopilotHold":true}'::jsonb
  where r.id=campaign and r.tenant_id=t and r.actor_id=actor and r.state='capturing' and r.attempts=0
    and r.lease_token is null and r.source_path is null and r.draft is null and not (r.checkpoint ? 'referenceEngine')
  returning r.* into c;
  if not found then return; end if;
  if c.checkpoint #>> '{setup,date}' is not null and c.checkpoint #>> '{setup,time}' is not null then
    planned:=((c.checkpoint #>> '{setup,date}')||'T'||(c.checkpoint #>> '{setup,time}'))::timestamp at time zone c.timezone;
  end if;
  insert into public.client_design_jobs(id,tenant_id,campaign_id,type,send_at,build_by)
  values(c.id,c.tenant_id,c.id,'steal',planned,coalesce(planned-interval '2 days',now()));
end $$;
revoke all on function private.park_client_design(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function private.keep_client_design_identity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.checkpoint->>'referenceEngine'='client_claude'
    and new.checkpoint->>'referenceEngine' is distinct from 'client_claude' then
    raise exception 'Continue this job through the client design connector' using errcode='PT409';
  end if;
  return new;
end $$;
revoke all on function private.keep_client_design_identity() from public,anon,authenticated,service_role;
create trigger keep_client_design_identity before update of checkpoint on public.reference_campaigns for each row execute function private.keep_client_design_identity();

-- Normal entry points reuse the original request authorization and idempotency.
create function public.begin_client_design_campaign(t uuid,request uuid,reference uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare campaign uuid; actor uuid=auth.uid();
begin
  campaign:=public.begin_reference_campaign(t,request,reference);
  perform private.park_client_design(t,actor,campaign);
  return campaign;
end $$;
revoke all on function public.begin_client_design_campaign(uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.begin_client_design_campaign(uuid,uuid,uuid) to authenticated;

create function public.submit_client_design_setup(t uuid,actor uuid,target uuid,expected integer,prepared jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare outcome jsonb; job jsonb;
begin
  outcome:=public.submit_campaign_setup(t,actor,target,expected,prepared);
  for job in select value from jsonb_array_elements(outcome->'jobs') where value->>'kind'='reference' loop
    perform private.park_client_design(t,actor,(job->>'id')::uuid);
  end loop;
  return outcome;
end $$;
revoke all on function public.submit_client_design_setup(uuid,uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.submit_client_design_setup(uuid,uuid,uuid,integer,jsonb) to service_role;

-- OAuth access and refresh tokens are separate from normal GROS sessions.
-- An authorization code and a refresh token each rotate exactly once.
create function public.exchange_client_design_grant(p_kind text,p_prior text,p_challenge text,p_access text,p_refresh text)
returns boolean language plpgsql security definer set search_path='' as $$
declare touched uuid;
begin
  perform private.require_service();
  if p_kind not in ('code','refresh') then return false; end if;
  update public.client_design_credentials c
  set code_hash=null,challenge=null,access_hash=p_access,access_expires=now()+interval '1 hour',
      refresh_hash=p_refresh,refresh_expires=now()+interval '30 days'
  where c.revoked_at is null and private.client_design_owner(c.tenant_id,c.actor_id)
   and ((p_kind='code' and c.code_hash=p_prior and c.challenge=p_challenge and c.code_expires>now())
    or (p_kind='refresh' and c.refresh_hash=p_prior and c.refresh_expires>now()))
  returning c.id into touched;
  return touched is not null;
end $$;

create function public.client_design_claim(t uuid,actor uuid,job uuid,p_lease uuid,p_playbook jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then raise exception 'Workspace owner required' using errcode='42501'; end if;
  select * into j from public.client_design_jobs where id=job and tenant_id=t for update;
  if not found then raise exception 'Design job unavailable' using errcode='42501'; end if;
  if j.status in ('claimed','qa_failed') and j.lease_until>now() and j.worker=actor and j.lease=p_lease then
    return to_jsonb(j);
  end if;
  if j.status not in ('queued','claimed','qa_failed') or j.lease_until>now() or j.attempts>=3 then
    raise exception 'Design job cannot be claimed' using errcode='PT409';
  end if;
  update public.client_design_jobs
  set status='claimed',worker=actor,lease=p_lease,lease_until=now()+interval '60 minutes',
      attempts=attempts+1,try_count=0,playbook=p_playbook,updated_at=now()
  where id=j.id returning * into j;
  update public.reference_campaigns set progress='Your Claude account is designing this email',updated_at=now() where id=j.campaign_id and tenant_id=t;
  insert into public.client_design_events(job_id,event) values(job,'claimed');
  return to_jsonb(j);
end $$;

create function public.client_design_add_asset(
 t uuid,actor uuid,job uuid,p_lease uuid,p_asset uuid,p_source text,p_path text,p_role text,p_product uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare asset public.client_design_assets;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then raise exception 'Workspace owner required' using errcode='42501'; end if;
  perform 1 from public.client_design_jobs where id=job and tenant_id=t and worker=actor and lease=p_lease
    and lease_until>now() and status in ('claimed','qa_failed') for update;
  if not found then raise exception 'Claim this job first' using errcode='PT409';end if;
  if p_path<>t::text||'/'||job::text||'/'||p_asset::text then raise exception 'Asset path mismatch';end if;
  select * into asset from public.client_design_assets where job_id=job and source_url=p_source and role=p_role;
  if found then return to_jsonb(asset);end if;
  if (select count(*) from public.client_design_assets where job_id=job)>=30 then raise exception 'Asset limit reached';end if;
  insert into public.client_design_assets(job_id,id,source_url,path,role,product_id)
  values(job,p_asset,p_source,p_path,p_role,p_product) returning * into asset;
  return to_jsonb(asset);
end $$;

create function public.client_design_submit(
 t uuid,actor uuid,job uuid,p_lease uuid,p_version integer,p_digest text,p_design jsonb,p_qa jsonb,p_draft jsonb,p_phone text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.client_design_jobs; d public.client_design_submissions; next_status text; passed boolean;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then raise exception 'Workspace owner required' using errcode='42501'; end if;
  select * into j from public.client_design_jobs where id=job and tenant_id=t for update;
  if not found then raise exception 'Design job unavailable' using errcode='42501';end if;
  select * into d from public.client_design_submissions where job_id=job and version=p_version;
  if found then
    if d.digest<>p_digest then raise exception 'That design version already has different content' using errcode='PT409';end if;
    return jsonb_build_object('design_id',d.id,'qa',d.qa,'status',j.status);
  end if;
  if j.worker is distinct from actor or j.lease is distinct from p_lease or j.lease_until is null or j.lease_until<=now()
     or j.status not in ('claimed','qa_failed') or j.try_count>=3
     or p_version<>1+coalesce((select max(version) from public.client_design_submissions where job_id=job),0) then
    raise exception 'Claim this job with the correct next version' using errcode='PT409';
  end if;
  passed:=p_qa->'passed'='true'::jsonb;
  if passed and (p_draft is null or p_phone is null or p_phone not like t::text||'/'||j.campaign_id::text||'/%') then
    raise exception 'A passed submission needs a saved preview';
  end if;
  insert into public.client_design_submissions(job_id,version,digest,design,qa,playbook_version)
  values(job,p_version,p_digest,p_design,p_qa,j.playbook->>'version') returning * into d;
  next_status:=case when passed then 'awaiting_approval' when j.try_count>=2 then 'needs_you' else 'qa_failed' end;
  update public.client_design_jobs set status=next_status,try_count=try_count+1,
    lease=case when next_status='qa_failed' then lease else null end,
    lease_until=case when next_status='qa_failed' then lease_until else null end,updated_at=now()
  where id=job;
  update public.reference_campaigns set
    state=case when passed then 'ready' when next_status='needs_you' then 'failed' else 'generating' end,
    draft=case when passed then p_draft else null end,phone_path=case when passed then p_phone else null end,
    image_path=case when passed then p_phone else null end,
    progress=case when passed then 'Claude draft ready for review' when next_status='needs_you' then 'Design needs your review' else 'Claude is correcting the design checks' end,
    error=case when next_status='needs_you' then left(coalesce(p_qa #>> '{issues,0,message}','The design did not pass its checks.'),760) else null end,
    checkpoint=checkpoint||jsonb_build_object('autopilotHold',true,'clientDesignJob',job),
    revision=revision+1,updated_at=now()
  where id=j.campaign_id and tenant_id=t and checkpoint->>'referenceEngine'='client_claude';
  if not found then raise exception 'The campaign is no longer assigned to this design job' using errcode='PT409';end if;
  insert into public.client_design_events(job_id,event,details) values(job,next_status,jsonb_build_object('version',p_version));
  return jsonb_build_object('design_id',d.id,'qa',d.qa,'status',next_status);
end $$;

create function public.client_design_problem(t uuid,actor uuid,job uuid,p_lease uuid,reason text)
returns void language plpgsql security definer set search_path='' as $$
declare campaign uuid;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then raise exception 'Workspace owner required' using errcode='42501';end if;
  update public.client_design_jobs set status='needs_you',problem=left(reason,760),lease=null,lease_until=null,updated_at=now()
    where id=job and tenant_id=t and worker=actor and lease=p_lease and lease_until>now() and status in ('claimed','qa_failed')
    returning campaign_id into campaign;
  if not found then raise exception 'Claim this job first' using errcode='PT409';end if;
  update public.reference_campaigns set state='failed',progress='Design needs your review',error=left(reason,760),updated_at=now() where id=campaign and tenant_id=t;
  insert into public.client_design_events(job_id,event) values(job,'needs_you');
end $$;

do $$
declare signature text;
begin
  foreach signature in array array['exchange_client_design_grant(text,text,text,text,text)','client_design_claim(uuid,uuid,uuid,uuid,jsonb)','client_design_add_asset(uuid,uuid,uuid,uuid,uuid,text,text,text,uuid)','client_design_submit(uuid,uuid,uuid,uuid,integer,text,jsonb,jsonb,jsonb,text)','client_design_problem(uuid,uuid,uuid,uuid,text)'] loop
    execute 'revoke all on function public.'||signature||' from public,anon,authenticated';
    execute 'grant execute on function public.'||signature||' to service_role';
  end loop;
end $$;
