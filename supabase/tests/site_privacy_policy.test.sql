begin;
select plan(30);

-- Synthetic seed only: owner ...01 and staff ...05 belong to workspace
-- 101; owner ...04 belongs to workspace 102. Every change rolls back.
create function pg_temp.privacy_job(key text, age interval default '0',
  kind text default 'brand.read_site', domain text default 'cedar-lane.example') returns uuid
language sql as $$
  insert into public.job_runs(tenant_id,kind,idempotency_key,input,created_by,created_at,status,lease_token,lease_until)
    values ('00000000-0000-4000-8000-000000000101',kind,key,jsonb_build_object('domain',domain),
      '00000000-0000-4000-8000-000000000001',now()-age,
      'running','00000000-0000-4000-8000-00000000aaaa',now()+interval '1 minute')
    returning id
$$;
create function pg_temp.keep_privacy(job uuid, url text default 'https://cedar-lane.example/policies/privacy-policy',
  page text default 'https://cedar-lane.example/', label text default 'Privacy policy') returns boolean
language sql as $$
  select public.record_site_privacy(job,'00000000-0000-4000-8000-00000000aaaa',url,page,label)
$$;
create function pg_temp.privacy_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
select set_config('test.privacy.old',pg_temp.privacy_job('privacy-old','1 hour')::text,true);
select set_config('test.privacy.new',pg_temp.privacy_job('privacy-new')::text,true);
select set_config('test.privacy.other',pg_temp.privacy_job('privacy-catalog',kind=>'brand.read_catalog')::text,true);
select set_config('test.privacy.invalid',pg_temp.privacy_job('privacy-invalid',domain=>'localhost')::text,true);
select set_config('test.privacy.expired',pg_temp.privacy_job('privacy-expired')::text,true);
update public.job_runs set lease_until=now()-interval '1 second' where id=current_setting('test.privacy.expired')::uuid;
select set_config('test.privacy.domain',(select domain from public.brand_profiles
  where tenant_id='00000000-0000-4000-8000-000000000101'),true);
update public.brand_profiles set domain='cedar-lane.example' where tenant_id='00000000-0000-4000-8000-000000000101';

-- The browser may read its workspace's source but cannot write one.
select ok(not bool_or(has_function_privilege(r,'public.record_site_privacy(uuid,uuid,text,text,text)','execute'))
  and has_function_privilege('service_role','public.record_site_privacy(uuid,uuid,text,text,text)','execute'),
  'only the worker can record a policy link') from unnest(array['anon','authenticated']) r;
select ok(not has_table_privilege('anon','public.brand_privacy_links','select'),'anonymous visitors cannot read policy sources');
select ok(not bool_or(has_table_privilege(r,'public.brand_privacy_links',p)),'browser roles and the worker cannot write the table directly')
  from unnest(array['anon','authenticated','service_role']) r,
    unnest(array['insert','update','delete','truncate','references','trigger','maintain']) p;
select ok(relrowsecurity,'row level security is enabled') from pg_class where oid='public.brand_privacy_links'::regclass;

set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok(format('select pg_temp.keep_privacy(%L)',current_setting('test.privacy.new')),'42501',null,
  'the role must also be present in the worker token');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select throws_ok(format('select public.record_site_privacy(%L,gen_random_uuid(),%L,%L,%L)',
  current_setting('test.privacy.new'),'https://cedar-lane.example/privacy','https://cedar-lane.example/','Privacy policy'),
  'PT409',null,'a wrong lease keeps nothing');
select throws_ok(format('select pg_temp.keep_privacy(%L)',current_setting('test.privacy.expired')),'PT409',null,
  'an expired lease keeps nothing');
select throws_ok(format('select pg_temp.keep_privacy(%L)',current_setting('test.privacy.other')),'23514',null,
  'another reader cannot write a policy');
select throws_ok(format('select pg_temp.keep_privacy(%L)',current_setting('test.privacy.invalid')),'23514',null,
  'a job without a valid site cannot write a policy');
select throws_ok(format('select pg_temp.keep_privacy(%L,%L)',current_setting('test.privacy.new'),bad),'23514',null,
  'invalid destination refused: '||why) from (values
    ('https://other.example/privacy','external policy'),
    ('https://cedar-lane.example.evil.test/privacy','lookalike host'),
    ('http://cedar-lane.example/privacy','HTTP'),
    ('https://owner@cedar-lane.example/privacy','credentials'),
    ('https://cedar-lane.example:8443/privacy','custom port'),
    ('https://cedar-lane.example/pri%0avacy','encoded control'),
    ('https://cedar-lane.example/'||repeat('x',500),'overlong URL')
  ) x(bad,why);
select throws_ok(format('select pg_temp.keep_privacy(%L,%L,%L)',current_setting('test.privacy.new'),
  'https://cedar-lane.example/privacy','https://other.example/'),'23514',null,'source page must belong to the same store');
select throws_ok(format('select pg_temp.keep_privacy(%L,%L,%L,%L)',current_setting('test.privacy.new'),
  'https://cedar-lane.example/privacy','https://cedar-lane.example/',''),'23514',null,'a source label is required');

select ok(pg_temp.keep_privacy(current_setting('test.privacy.old')::uuid),'a leased site read keeps the captured link');
select is((select url||' '||source_page||' '||label from public.brand_privacy_links
  where tenant_id='00000000-0000-4000-8000-000000000101'),
  'https://cedar-lane.example/policies/privacy-policy https://cedar-lane.example/ Privacy policy',
  'the exact destination and source are saved');
select ok(pg_temp.keep_privacy(current_setting('test.privacy.new')::uuid,'https://www.cedar-lane.example/legal/privacy-policy'),
  'a newer read may keep a policy on an own subdomain');
select ok(not pg_temp.keep_privacy(current_setting('test.privacy.old')::uuid),'a late older read cannot replace a newer source');
select is((select url from public.brand_privacy_links where tenant_id='00000000-0000-4000-8000-000000000101'),
  'https://www.cedar-lane.example/legal/privacy-policy','the newer destination stays');
select throws_ok(format($$insert into public.brand_privacy_links(tenant_id,run_id,domain,url,source_page,label)
  values('00000000-0000-4000-8000-000000000101',%L,'cedar-lane.example',
    'https://cedar-lane.example/privacy','https://cedar-lane.example/','Privacy policy')$$,
  current_setting('test.privacy.new')),'42501',null,'the worker cannot bypass the lease command');
reset role;

update public.brand_profiles set domain='changed.example' where tenant_id='00000000-0000-4000-8000-000000000101';
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select ok(not pg_temp.keep_privacy(current_setting('test.privacy.new')::uuid),'a read of a website the store left cannot write');
reset role;
update public.brand_profiles set domain='cedar-lane.example' where tenant_id='00000000-0000-4000-8000-000000000101';

set local role authenticated;
select pg_temp.privacy_user('00000000-0000-4000-8000-000000000005');
select is((select count(*)::integer from public.brand_privacy_links),1,'staff can read their workspace source');
select throws_ok(format('select pg_temp.keep_privacy(%L)',current_setting('test.privacy.new')),'42501',null,
  'a member cannot invoke the worker command');
select pg_temp.privacy_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.brand_privacy_links),0,'another workspace cannot read it');
reset role;
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
select throws_ok('select count(*) from public.brand_privacy_links','42501',null,'anonymous visitors cannot query the table');
reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select public.record_site_findings(current_setting('test.privacy.new')::uuid,'00000000-0000-4000-8000-00000000aaaa','[]','[]',false);
select throws_ok(format('select pg_temp.keep_privacy(%L)',current_setting('test.privacy.new')),'PT409',null,
  'a completed job cannot write another policy');
reset role;

select * from finish();
rollback;
