begin;
select plan(22);

-- BRAND-FRESH-001: the brand's readers are queued again on a schedule.
-- Workspace 101 (owner ...01) is a synthetic brand, cedar-lane.example;
-- workspace 102 (owner ...04) is made a real brand below. Both get a
-- sample Klaviyo connection.
create function pg_temp.job(tenant text, kind text, age interval, st text default 'succeeded') returns text
language sql as $$
  insert into public.job_runs(tenant_id,kind,idempotency_key,input,created_by,created_at,updated_at,status)
    values (tenant::uuid,kind,kind||':test:'||gen_random_uuid(),'{}'::jsonb,
      (select profile_id from public.tenant_memberships where tenant_id=tenant::uuid and role='owner' limit 1),
      now()-age,now()-age,st)
    returning id::text
$$;
create function pg_temp.fresh(tenant text, kind text) returns integer language sql as $$
  select count(*)::integer from public.job_runs
    where tenant_id=tenant::uuid and kind=$2 and created_at > now() - interval '1 hour'
$$;
create function pg_temp.newest(tenant text, kind text) returns public.job_runs language sql as $$
  select * from public.job_runs where tenant_id=tenant::uuid and kind=$2 order by created_at desc limit 1
$$;
create function pg_temp.connect(tenant text, owner text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner,'role','authenticated')::text,true);
  set local role authenticated;
  perform public.set_fixture_connection(tenant::uuid,'klaviyo','connected');
  reset role;
end $$;
create function pg_temp.refresh(lim integer) returns integer language plpgsql as $$
declare n integer;
begin
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  n := public.queue_brand_refresh(lim);
  reset role;
  perform set_config('request.jwt.claims','{}',true);
  return n;
end $$;

select ok(has_function_privilege('service_role','public.queue_brand_refresh(integer)','execute')
  and not has_function_privilege('authenticated','public.queue_brand_refresh(integer)','execute')
  and not has_function_privilege('anon','public.queue_brand_refresh(integer)','execute'),
  'only the worker queues the refresh');

select pg_temp.connect('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001');
select pg_temp.connect('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004');
-- Every earlier read in the two workspaces is old and finished, so only
-- the reads made below decide what is due.
update public.job_runs set created_at=now()-interval '60 days', updated_at=now()-interval '60 days', status='succeeded'
  where tenant_id in ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000102')
    and kind in ('brand.read_site','brand.read_catalog','brand.read_history','brand.read_ads','brand.read_reviews');
update public.brand_profiles set synthetic=false, domain='north-studio.com' where tenant_id='00000000-0000-4000-8000-000000000102';
insert into public.onboarding_steps(tenant_id, finished_at) values
  ('00000000-0000-4000-8000-000000000101', now()), ('00000000-0000-4000-8000-000000000102', now())
  on conflict (tenant_id) do update set finished_at = now();

-- 102's catalog can never be read (a real brand on a sample Klaviyo): the
-- oldest due read of all, it must not take the only place below.
select pg_temp.job('00000000-0000-4000-8000-000000000102','brand.read_catalog','30 days');
select pg_temp.job('00000000-0000-4000-8000-000000000101','brand.read_site','9 days');
select pg_temp.job('00000000-0000-4000-8000-000000000101','brand.read_reviews','1 day');
select pg_temp.job('00000000-0000-4000-8000-000000000101','brand.read_catalog','2 days','failed');
select pg_temp.job('00000000-0000-4000-8000-000000000101','brand.read_history','10 days','queued');
select pg_temp.job('00000000-0000-4000-8000-000000000102','brand.read_ads','8 days');

-- Only the worker, with its own role in the request.
set local role service_role;
select throws_ok($$select public.queue_brand_refresh(5)$$,'42501',null,'a call without the worker''s role is refused');
reset role;
select throws_ok($$select pg_temp.refresh(0)$$,'22023',null,'a limit below one is refused');

select is(pg_temp.refresh(1),1,'one place: one read queued');
select is((select input->>'domain'||' '||status||' '||idempotency_key from pg_temp.newest('00000000-0000-4000-8000-000000000101','brand.read_site')),
  'cedar-lane.example queued brand.read_site:cedar-lane.example:'||to_char(now() at time zone 'UTC','YYYY-MM-DD'),
  'the oldest source that can be read takes it, with the owner''s daily key');

select is(pg_temp.refresh(200),1,'then the remaining weekly source that is due');
select is(pg_temp.fresh('00000000-0000-4000-8000-000000000101','brand.read_catalog'),0,'products read two days ago are not due, including failed reads');
select pg_temp.job('00000000-0000-4000-8000-000000000101','brand.read_catalog','6 days 23 hours','failed');
select is(pg_temp.refresh(200),0,'products are not due before a full seven days');
-- Replace the newest catalog age, retaining its failure status.
update public.job_runs set created_at=now()-interval '7 days'
  where id=(pg_temp.newest('00000000-0000-4000-8000-000000000101','brand.read_catalog')).id;
-- The two-day fixture would otherwise become newest again.
update public.job_runs set created_at=now()-interval '8 days'
  where tenant_id='00000000-0000-4000-8000-000000000101' and kind='brand.read_catalog'
    and created_at > now()-interval '7 days';
select is(pg_temp.refresh(200),1,'products are due at exactly seven days');
select is((pg_temp.newest('00000000-0000-4000-8000-000000000101','brand.read_catalog')).input,'{"mode":"fixture"}'::jsonb,
  'the catalog is read again weekly, also after a failed read');
select is(pg_temp.fresh('00000000-0000-4000-8000-000000000101','brand.read_reviews'),0,'a read from yesterday is not due');
select is(pg_temp.fresh('00000000-0000-4000-8000-000000000101','brand.read_history'),0,'a read still waiting is left alone');
select is(pg_temp.fresh('00000000-0000-4000-8000-000000000101','brand.read_ads'),0,'a source never read before is not started');
select is(pg_temp.fresh('00000000-0000-4000-8000-000000000102','brand.read_catalog'),0,
  'a real brand on a sample Klaviyo gets no catalog read');
select is((pg_temp.newest('00000000-0000-4000-8000-000000000102','brand.read_ads')).input,
  '{"domain":"north-studio.com","mode":"live"}'::jsonb,'a real brand''s ads are read again from its current website');
select is((pg_temp.newest('00000000-0000-4000-8000-000000000102','brand.read_ads')).created_by,
  '00000000-0000-4000-8000-000000000004'::uuid,'in the name of the workspace''s owner');

select is(pg_temp.refresh(200),0,'asked again: nothing new, everything is waiting');
select is(pg_temp.fresh('00000000-0000-4000-8000-000000000101','brand.read_catalog'),1,'weekly products are not queued twice');
select is(pg_temp.fresh('00000000-0000-4000-8000-000000000101','brand.read_site'),1,'the website read is not queued twice');

-- A real brand with a live Klaviyo gets its catalog read.
update public.workspace_connections set mode='live' where tenant_id='00000000-0000-4000-8000-000000000102' and provider='klaviyo';
select is(pg_temp.refresh(200),1,'a live Klaviyo');
select is((pg_temp.newest('00000000-0000-4000-8000-000000000102','brand.read_catalog')).input,'{"mode":"live"}'::jsonb,
  'reads the real brand''s catalog');

-- Unfinished setup: nothing.
update public.onboarding_steps set finished_at=null where tenant_id='00000000-0000-4000-8000-000000000102';
select pg_temp.job('00000000-0000-4000-8000-000000000102','brand.read_reviews','9 days');
select is(pg_temp.refresh(200),0,'a workspace still in setup is not read again');

select * from finish();
rollback;
