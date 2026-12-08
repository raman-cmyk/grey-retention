-- GROS-REPLICA-002. A campaign design job, independent of GROS conversations.
create table public.reference_campaigns (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id),
 actor_id uuid not null references public.profiles(id),
 request_key uuid not null, reference_id uuid not null,
 revision integer not null default 1,
 timezone text not null,
 state text not null default 'capturing' check(state in ('capturing','generating','repairing','rendering','ready','pushing','scheduling','scheduled','failed','unknown')),
 progress text not null default 'Capturing the full reference', error text,
 draft jsonb, edits jsonb, checkpoint jsonb not null default '{}',
 send_at timestamptz, image_path text, phone_path text, source_path text,
 lease_token uuid, lease_until timestamptz, available_at timestamptz not null default now(), attempts integer not null default 0,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(tenant_id,actor_id,request_key), unique(tenant_id,id),
 check(draft is null or (jsonb_typeof(draft)='object' and octet_length(draft::text)<=60000)),
 check(edits is null or (jsonb_typeof(edits)='object' and octet_length(edits::text)<=20000)),
 check(octet_length(checkpoint::text)<=80000)
);
alter table public.reference_campaigns enable row level security;
create policy own_reference_campaign on public.reference_campaigns for select to authenticated
 using(actor_id=auth.uid() and private.is_active_member(tenant_id));
revoke all on public.reference_campaigns from anon,authenticated;
grant select on public.reference_campaigns to authenticated;
grant all on public.reference_campaigns to service_role;
create index reference_campaign_due on public.reference_campaigns(state,lease_until,updated_at);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('reference-campaigns','reference-campaigns',false,12000000,array['image/jpeg','application/json']) on conflict(id) do nothing;
create policy own_reference_campaign_image on storage.objects for select to authenticated using(
 bucket_id='reference-campaigns' and exists(select 1 from public.reference_campaigns c
 where c.tenant_id::text=split_part(name,'/',1) and c.id::text=split_part(name,'/',2)
 and c.actor_id=auth.uid() and private.is_active_member(c.tenant_id)));

create table public.reference_campaign_events (
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null,campaign_id uuid not null,actor_id uuid not null references public.profiles(id),revision integer not null,detail jsonb not null,created_at timestamptz not null default now(),
 foreign key(tenant_id,campaign_id) references public.reference_campaigns(tenant_id,id)
);
alter table public.reference_campaign_events enable row level security;
create policy own_reference_campaign_event on public.reference_campaign_events for select to authenticated using(exists(select 1 from public.reference_campaigns c where c.tenant_id=reference_campaign_events.tenant_id and c.id=campaign_id and c.actor_id=auth.uid() and private.is_active_member(c.tenant_id)));
revoke all on public.reference_campaign_events from anon,authenticated;
grant select on public.reference_campaign_events to authenticated;
grant all on public.reference_campaign_events to service_role;

create function public.begin_reference_campaign(t uuid,request uuid,reference uuid) returns uuid
 language plpgsql security definer set search_path='' as $$
declare v uuid; tz text;
begin
 perform private.require_member(t,true);
 perform pg_advisory_xact_lock(hashtextextended(t::text||auth.uid()::text,142));
 select id into v from public.reference_campaigns where tenant_id=t and actor_id=auth.uid() and request_key=request;
 if found then return v;end if;
 if (select count(*) from public.reference_campaigns where tenant_id=t and created_at>now()-interval '1 minute')>=5 then
 raise exception 'Wait a minute before starting another design' using errcode='23514';end if;
 select timezone into tz from public.tenants where id=t and status='active';
 if tz is null then raise exception 'Workspace unavailable' using errcode='42501';end if;
 insert into public.reference_campaigns(tenant_id,actor_id,request_key,reference_id,timezone) values(t,auth.uid(),request,reference,tz) returning id into v;
 return v;
end $$;

create function public.claim_reference_campaign(campaign uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 select r.* into c from public.reference_campaigns r join public.tenants t on t.id=r.tenant_id and t.status='active'
 where (campaign is null or r.id=campaign) and r.state in ('capturing','generating','repairing','rendering','pushing','scheduling')
 and r.available_at<=now() and (r.lease_until is null or r.lease_until<now())
 and exists(select 1 from public.tenant_memberships m where m.tenant_id=r.tenant_id and m.profile_id=r.actor_id and m.role='owner' and m.status='active')
 order by r.updated_at limit 1 for update of r skip locked;
 if not found then return null;end if;
 if c.attempts>=16 then update public.reference_campaigns set state='unknown',progress='This job needs a status check',error='The retry limit was reached. Review this campaign before creating another copy.' where id=c.id;return null;end if;
 update public.reference_campaigns set lease_token=gen_random_uuid(),lease_until=now()+interval '3 minutes',attempts=attempts+1,updated_at=now() where id=c.id returning * into c;
 return to_jsonb(c);
end $$;

create function public.save_reference_campaign_progress(campaign uuid,lease uuid,patch jsonb,release boolean default false) returns void
 language plpgsql security definer set search_path='' as $$
begin
 update public.reference_campaigns c set
 state=coalesce(patch->>'state',c.state), progress=coalesce(patch->>'progress',c.progress),
 available_at=coalesce((patch->>'available_at')::timestamptz,c.available_at),
 error=case when patch?'error' then patch->>'error' else c.error end,
 draft=case when patch?'draft' then patch->'draft' else c.draft end,
 checkpoint=coalesce(patch->'checkpoint',c.checkpoint),
 image_path=case when patch?'image_path' then patch->>'image_path' else c.image_path end,
 phone_path=case when patch?'phone_path' then patch->>'phone_path' else c.phone_path end,
 source_path=case when patch?'source_path' then patch->>'source_path' else c.source_path end,
 lease_until=case when release then null else c.lease_until end,
 lease_token=case when release then null else c.lease_token end,updated_at=now()
 where c.id=campaign and c.lease_token=lease and c.lease_until>now();
 if not found then raise exception 'Job lease changed' using errcode='PT409';end if;
end $$;

create function public.edit_reference_campaign(t uuid,campaign uuid,expected integer,input jsonb) returns void
 language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 perform private.require_member(t,true);
 select * into c from public.reference_campaigns where id=campaign and tenant_id=t and actor_id=auth.uid() for update;
 if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
 if c.revision<>expected or c.state<>'ready' then raise exception 'Review the latest ready design' using errcode='PT409';end if;
 if jsonb_typeof(input)<>'object' or length(input->>'subject') not between 1 and 120 or length(input->>'preview')>200
 or jsonb_typeof(input->'links')<>'array' then raise exception 'Invalid campaign edits' using errcode='23514';end if;
 update public.reference_campaigns set edits=input,revision=revision+1,updated_at=now() where id=c.id;
end $$;

create function public.queue_reference_campaign(t uuid,campaign uuid,expected integer,instant timestamptz,confirmed boolean) returns void
 language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 perform private.require_member(t,true);
 perform pg_advisory_xact_lock(hashtextextended(t::text,142));
 select * into c from public.reference_campaigns where id=campaign and tenant_id=t and actor_id=auth.uid() for update;
 if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
 if c.revision<>expected or c.state<>'ready' then raise exception 'Review the latest ready design' using errcode='PT409';end if;
 if confirmed is distinct from true or instant is null or instant<now()+interval '15 minutes' or coalesce(c.edits->>'audience','')='' then
 raise exception 'Confirm a future send and an explicit audience' using errcode='23514';end if;
 if exists(select 1 from public.reference_campaigns other where other.tenant_id=t and other.id<>campaign
 and other.state in ('pushing','scheduling','scheduled','unknown') and (other.send_at at time zone c.timezone)::date=(instant at time zone c.timezone)::date) then
 raise exception 'Another campaign already occupies that date' using errcode='23514';end if;
 update public.reference_campaigns set state='pushing',send_at=instant,progress='Preparing your reviewed campaign in Klaviyo',lease_token=null,lease_until=null,available_at=now(),updated_at=now() where id=c.id;
 insert into public.reference_campaign_events(tenant_id,campaign_id,actor_id,revision,detail) values(t,c.id,auth.uid(),c.revision,jsonb_build_object('sendAt',instant,'audience',c.edits->>'audience','edits',c.edits));
end $$;

create function public.retry_reference_campaign(t uuid,campaign uuid,expected integer) returns void language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 perform private.require_member(t,true);
 select * into c from public.reference_campaigns where id=campaign and tenant_id=t and actor_id=auth.uid() for update;
 if not found then raise exception 'Campaign unavailable' using errcode='42501';end if;
 if c.revision<>expected or c.state<>'failed' or c.checkpoint?'delivery' or coalesce((c.checkpoint->>'scheduleStarted')::boolean,false) then raise exception 'Check the existing campaign before retrying' using errcode='PT409';end if;
 update public.reference_campaigns set state=case when c.draft is not null then 'rendering' else 'capturing' end,
 checkpoint='{}',revision=revision+1,attempts=0,error=null,progress='Retrying your design',lease_token=null,lease_until=null,available_at=now(),updated_at=now() where id=c.id;
end $$;
revoke all on function public.retry_reference_campaign(uuid,uuid,integer) from public,anon;
grant execute on function public.retry_reference_campaign(uuid,uuid,integer) to authenticated;

revoke all on function public.begin_reference_campaign(uuid,uuid,uuid), public.edit_reference_campaign(uuid,uuid,integer,jsonb),public.queue_reference_campaign(uuid,uuid,integer,timestamptz,boolean) from public,anon;
grant execute on function public.begin_reference_campaign(uuid,uuid,uuid), public.edit_reference_campaign(uuid,uuid,integer,jsonb),public.queue_reference_campaign(uuid,uuid,integer,timestamptz,boolean) to authenticated;
revoke all on function public.claim_reference_campaign(uuid),public.save_reference_campaign_progress(uuid,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.claim_reference_campaign(uuid),public.save_reference_campaign_progress(uuid,uuid,jsonb,boolean) to service_role;
