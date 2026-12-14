begin;
select plan(24);

-- POP-FIX-105. Synthetic seed only: owner ...01 belongs to workspace 101;
-- owner ...04 belongs to workspace 102. Every change rolls back.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.clean() returns jsonb language sql as $$
  select '{"hasText":false,"textCoverage":0,"type":"lifestyle","hasBadgesOrArrows":false,"hasWatermark":false,"focalX":0.4,"focalY":0.3,"checkedBy":"model","model":"gemini-test"}'::jsonb
$$;
-- Start from an empty queue (seed photos may already be queued).
delete from public.brand_photo_checks;

-- Table rules.
select ok(relrowsecurity,'row level security is enabled') from pg_class where oid='public.brand_photo_checks'::regclass;
select ok(not has_table_privilege('anon','public.brand_photo_checks','select'),'anonymous visitors cannot read photo checks');
select ok(not bool_or(has_table_privilege(r,'public.brand_photo_checks',p)),'browser roles and the worker cannot write the table directly')
  from unnest(array['anon','authenticated','service_role']) r,
    unnest(array['insert','update','delete','truncate','references','trigger']) p;
select ok(not bool_or(has_function_privilege(r,f,'execute')),'browser roles cannot run the worker commands')
  from unnest(array['anon','authenticated']) r,
    unnest(array['public.claim_photo_checks(integer)','public.finish_photo_check(uuid,text,uuid,jsonb)',
      'public.fail_photo_check(uuid,text,uuid,text)']) f;
select ok(bool_and(has_function_privilege('service_role',f,'execute')),'the worker can run its commands')
  from unnest(array['public.claim_photo_checks(integer)','public.finish_photo_check(uuid,text,uuid,jsonb)',
    'public.fail_photo_check(uuid,text,uuid,text)']) f;

-- A new site photo or product picture is queued once; repeats are no-ops.
select lives_ok($$select private.queue_photo_check('00000000-0000-4000-8000-000000000101','https://cedar-lane.example/photos/walk.jpg')$$,
  'queueing a photo works');
select lives_ok($$select private.queue_photo_check('00000000-0000-4000-8000-000000000101','https://cedar-lane.example/photos/walk.jpg')$$,
  'queueing the same photo again is a no-op');
select lives_ok($$select private.queue_photo_check('00000000-0000-4000-8000-000000000101','http://cedar-lane.example/photos/plain.jpg')$$,
  'a non-https address is skipped');
select is((select count(*)::int from public.brand_photo_checks where tenant_id='00000000-0000-4000-8000-000000000101'),1,
  'one pending check per photo address, https only');
update public.products set image_url='https://cedar-lane.example/photos/product.jpg'
  where id='00000000-0000-4000-8000-000000000301';
select is((select status from public.brand_photo_checks
  where tenant_id='00000000-0000-4000-8000-000000000101' and url='https://cedar-lane.example/photos/product.jpg'),'pending',
  'a product picture is queued when the catalog sets it');
select private.queue_photo_check('00000000-0000-4000-8000-000000000102','https://north-shore.example/photo.jpg');

-- Members read only their own workspace.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.brand_photo_checks where tenant_id='00000000-0000-4000-8000-000000000102'),0,
  'another workspace''s checks are invisible');
select ok((select count(*) from public.brand_photo_checks where tenant_id='00000000-0000-4000-8000-000000000101')>=2,
  'a member reads their workspace''s checks');
select throws_ok($$select * from public.claim_photo_checks(5)$$,'42501',null,'a member cannot claim checks');
reset role;

-- The worker claims, finishes and fails under its lease.
set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok($$select * from public.claim_photo_checks(5)$$,'42501',null,'the role must also be in the worker token');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select throws_ok($$select * from public.claim_photo_checks(0)$$,'22023',null,'a claim takes 1 to 50 photos');
create temp table claimed as select * from public.claim_photo_checks(50);
select ok((select count(*) from claimed where tenant_id='00000000-0000-4000-8000-000000000101')>=2,'due photos are claimed');
select is((select count(*)::int from public.claim_photo_checks(50) where tenant_id in
  ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000102')),0,'a leased photo is not claimed twice');
select throws_ok(format('select public.finish_photo_check(%L,%L,gen_random_uuid(),pg_temp.clean())',
  '00000000-0000-4000-8000-000000000101','https://cedar-lane.example/photos/walk.jpg'),'PT409',null,'a wrong lease stores nothing');
select throws_ok(format('select public.finish_photo_check(%L,%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  'https://cedar-lane.example/photos/walk.jpg',(select lease_token from claimed where url='https://cedar-lane.example/photos/walk.jpg'),
  '{"hasText":"no"}'),'23514',null,'an invalid result is refused');
select throws_ok(format('select public.finish_photo_check(%L,%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  'https://cedar-lane.example/photos/walk.jpg',(select lease_token from claimed where url='https://cedar-lane.example/photos/walk.jpg'),
  pg_temp.clean() || '{"textCoverage":1.5}'),'23514',null,'an out-of-range coverage is refused');
select lives_ok(format('select public.finish_photo_check(%L,%L,%L,pg_temp.clean())','00000000-0000-4000-8000-000000000101',
  'https://cedar-lane.example/photos/walk.jpg',(select lease_token from claimed where url='https://cedar-lane.example/photos/walk.jpg')),
  'the worker stores a check under its lease');
select results_eq($$select status,has_text,photo_type,focal_x::float8,checked_by from public.brand_photo_checks
  where tenant_id='00000000-0000-4000-8000-000000000101' and url='https://cedar-lane.example/photos/walk.jpg'$$,
  $$values ('done',false,'lifestyle',0.4::float8,'model')$$,'the check is stored once and done');
select lives_ok(format('select public.fail_photo_check(%L,%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  'https://cedar-lane.example/photos/product.jpg',(select lease_token from claimed where url='https://cedar-lane.example/photos/product.jpg'),
  'fetch_failed'),'a failed try is given back');
select ok((select status='failed' and available_at>now() and error_code='fetch_failed' from public.brand_photo_checks
  where tenant_id='00000000-0000-4000-8000-000000000101' and url='https://cedar-lane.example/photos/product.jpg'),
  'a failed try waits before it is retried');
reset role;

select * from finish();
rollback;
