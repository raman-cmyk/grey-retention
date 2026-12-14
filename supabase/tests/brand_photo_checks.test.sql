begin;
select plan(58);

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
    unnest(array['public.claim_photo_checks(integer,boolean,uuid[])','public.finish_photo_check(uuid,text,uuid,jsonb)',
      'public.fail_photo_check(uuid,text,uuid,text)','public.release_photo_check(uuid,text,uuid,integer,text)']) f;
select ok(bool_and(has_function_privilege('service_role',f,'execute')),'the worker can run its commands')
  from unnest(array['public.claim_photo_checks(integer,boolean,uuid[])','public.finish_photo_check(uuid,text,uuid,jsonb)',
    'public.fail_photo_check(uuid,text,uuid,text)','public.release_photo_check(uuid,text,uuid,integer,text)']) f;
select ok(not has_column_privilege('authenticated','public.brand_photo_checks','lease_token','select')
  and has_column_privilege('authenticated','public.brand_photo_checks','has_text','select'),
  'members read results but never the worker''s lease');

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

-- Lease rules on the other commands.
select throws_ok(format('select public.fail_photo_check(%L,%L,gen_random_uuid(),%L)','00000000-0000-4000-8000-000000000102',
  'https://north-shore.example/photo.jpg','fetch_failed'),'PT409',null,'a wrong lease gives no try back');
select throws_ok(format('select public.finish_photo_check(%L,%L,%L,pg_temp.clean())','00000000-0000-4000-8000-000000000101',
  'https://cedar-lane.example/photos/walk.jpg',(select lease_token from claimed where url='https://cedar-lane.example/photos/walk.jpg')),
  'PT409',null,'a finished check is never stored twice');
reset role;
update public.brand_photo_checks set lease_until = now() - interval '1 second'
  where url = 'https://north-shore.example/photo.jpg';
-- A finished photo whose wait is long over is still finished.
update public.brand_photo_checks set available_at = now() - interval '1 day'
  where url = 'https://cedar-lane.example/photos/walk.jpg';
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select throws_ok(format('select public.finish_photo_check(%L,%L,%L,pg_temp.clean())','00000000-0000-4000-8000-000000000102',
  'https://north-shore.example/photo.jpg',(select lease_token from claimed where url='https://north-shore.example/photo.jpg')),
  'PT409',null,'a check that ends after its lease ran out stores nothing');
create temp table again as select * from public.claim_photo_checks(50);
select results_eq($$select url, attempts from again order by url$$,
  $$values ('https://north-shore.example/photo.jpg'::text, 2)$$,
  'a photo whose lease ran out is claimed again with its next try; a done one never');
select isnt((select lease_token from again),(select lease_token from claimed where url='https://north-shore.example/photo.jpg'),
  'the new try has a new lease');
reset role;

-- The fourth try's lease runs out: the photo ends failed, never stuck checking.
update public.brand_photo_checks set attempts = 4, lease_until = now() - interval '1 second'
  where url = 'https://north-shore.example/photo.jpg';
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select is((select count(*)::int from public.claim_photo_checks(50) where url='https://north-shore.example/photo.jpg'),0,
  'a photo out of tries is not claimed');
reset role;
select results_eq($$select status, error_code, lease_token is null from public.brand_photo_checks
  where url='https://north-shore.example/photo.jpg'$$,
  $$values ('failed'::text, 'lease_expired'::text, true)$$,'a lease that ran out on the last try ends failed');
update public.brand_photo_checks set available_at = now() - interval '1 day'
  where url = 'https://north-shore.example/photo.jpg';
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select is((select count(*)::int from public.claim_photo_checks(50) where url='https://north-shore.example/photo.jpg'),0,
  'a failed photo out of tries is never claimed again');
reset role;

-- A failed try with tries left comes back once its wait is over.
update public.brand_photo_checks set available_at = now() - interval '1 second'
  where url = 'https://cedar-lane.example/photos/product.jpg';
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select results_eq($$select url, attempts from public.claim_photo_checks(50) where tenant_id='00000000-0000-4000-8000-000000000101'$$,
  $$values ('https://cedar-lane.example/photos/product.jpg'::text, 2)$$,'a failed try is retried after its wait');
reset role;

-- The site reader keeping a photo queues its check.
insert into public.job_runs(id,tenant_id,kind,idempotency_key,input,created_by,status,lease_token,lease_until)
  values ('00000000-0000-4000-8000-0000000c0001','00000000-0000-4000-8000-000000000101','brand.read_site','photo-check-site',
    '{"domain":"cedar-lane.example"}','00000000-0000-4000-8000-000000000001','running',
    '00000000-0000-4000-8000-00000000aaaa',now()+interval '1 minute');
insert into public.brand_photos(tenant_id,run_id,url,kind,page,source,position)
  values ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000c0001',
    'https://cedar-lane.example/photos/site-walk.jpg','lifestyle','home','page',0);
select results_eq($$select status, attempts from public.brand_photo_checks
  where tenant_id='00000000-0000-4000-8000-000000000101' and url='https://cedar-lane.example/photos/site-walk.jpg'$$,
  $$values ('pending'::text, 0)$$,'a site photo is queued when the site reader keeps it');

-- Fair order: round-robin across workspaces, and inside a workspace the
-- photos a popup looks at first (a site lifestyle photo before older
-- catalog pictures).
delete from public.brand_photo_checks where url <> 'https://cedar-lane.example/photos/site-walk.jpg';
insert into public.brand_photo_checks(tenant_id,url,available_at,created_at)
  select '00000000-0000-4000-8000-000000000101','https://cedar-lane.example/catalog/'||n||'.jpg',
    now()-interval '1 hour', now()-interval '1 hour' from generate_series(1,5) n;
insert into public.brand_photo_checks(tenant_id,url,available_at,created_at)
  values ('00000000-0000-4000-8000-000000000102','https://north-shore.example/later.jpg',now()-interval '1 minute',now()-interval '1 minute');
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
create temp table fair as select * from public.claim_photo_checks(2);
select results_eq($$select tenant_id::text, url from fair order by tenant_id$$,
  $$values ('00000000-0000-4000-8000-000000000101'::text,'https://cedar-lane.example/photos/site-walk.jpg'::text),
    ('00000000-0000-4000-8000-000000000102','https://north-shore.example/later.jpg')$$,
  'each workspace gets a turn, its site lifestyle photo first');
select is((select count(*)::int from public.claim_photo_checks(1) where tenant_id='00000000-0000-4000-8000-000000000101'),1,
  'the rest of a workspace follows');
select is((select count(*)::int from public.brand_photo_checks where status='checking' and attempts=1),3,
  'a claim counts one try per photo it hands out');
reset role;

-- A paused workspace's photos wait.
update public.tenants set status='paused' where id='00000000-0000-4000-8000-000000000102';
insert into public.brand_photo_checks(tenant_id,url) values ('00000000-0000-4000-8000-000000000102','https://north-shore.example/paused.jpg');
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select is((select count(*)::int from public.claim_photo_checks(50) where tenant_id='00000000-0000-4000-8000-000000000102'),0,
  'photos of a workspace that is not active are not claimed');
reset role;

-- Commands need the worker's role in its token, not only the database role.
update public.tenants set status='active' where id='00000000-0000-4000-8000-000000000102';
set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok(format('select public.finish_photo_check(%L,%L,gen_random_uuid(),pg_temp.clean())',
  '00000000-0000-4000-8000-000000000101','https://cedar-lane.example/photos/site-walk.jpg'),'42501',null,
  'finishing needs the worker token');
select throws_ok(format('select public.fail_photo_check(%L,%L,gen_random_uuid(),%L)',
  '00000000-0000-4000-8000-000000000101','https://cedar-lane.example/photos/site-walk.jpg','fetch_failed'),'42501',null,
  'failing needs the worker token');
select throws_ok(format('select public.release_photo_check(%L,%L,gen_random_uuid(),60,%L)',
  '00000000-0000-4000-8000-000000000101','https://cedar-lane.example/photos/site-walk.jpg','ai_cap_reached'),'42501',null,
  'releasing needs the worker token');
reset role;

-- Giving a claim back (AI budget spent, rate limit, outage) keeps the try.
delete from public.brand_photo_checks;
select private.queue_photo_check('00000000-0000-4000-8000-000000000101','https://cedar-lane.example/photos/a.jpg');
select private.queue_photo_check('00000000-0000-4000-8000-000000000102','https://north-shore.example/b.jpg');
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
create temp table spent as select * from public.claim_photo_checks(1, false, array['00000000-0000-4000-8000-000000000101'::uuid]);
select results_eq($$select url from spent$$,$$values ('https://north-shore.example/b.jpg'::text)$$,
  'a workspace out of AI budget in this run is left out of the claim');
create temp table mine as select * from public.claim_photo_checks(1);
select throws_ok(format('select public.release_photo_check(%L,%L,gen_random_uuid(),3600,%L)','00000000-0000-4000-8000-000000000101',
  'https://cedar-lane.example/photos/a.jpg','ai_cap_reached'),'PT409',null,'a wrong lease gives nothing back');
select throws_ok(format('select public.release_photo_check(%L,%L,%L,0,%L)','00000000-0000-4000-8000-000000000101',
  'https://cedar-lane.example/photos/a.jpg',(select lease_token from mine),'ai_cap_reached'),'23514',null,'a release waits 1 s to a day');
select lives_ok(format('select public.release_photo_check(%L,%L,%L,3600,%L)','00000000-0000-4000-8000-000000000101',
  'https://cedar-lane.example/photos/a.jpg',(select lease_token from mine),'ai_cap_reached'),'the worker gives a claim back');
reset role;
select results_eq($$select status, attempts, error_code, available_at > now() + interval '59 minutes' from public.brand_photo_checks
  where url='https://cedar-lane.example/photos/a.jpg'$$,$$values ('pending'::text, 0, 'ai_cap_reached'::text, true)$$,
  'a released photo keeps all its tries and waits');

-- The fourth try ending through fail_photo_check leaves the photo failed;
-- its source keeping it again queues it afresh.
update public.brand_photo_checks set attempts = 3, available_at = now() - interval '1 second'
  where url='https://cedar-lane.example/photos/a.jpg';
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
create temp table last_try as select * from public.claim_photo_checks(5) where url='https://cedar-lane.example/photos/a.jpg';
select is((select attempts from last_try),4,'the fourth try is claimed');
select lives_ok(format('select public.fail_photo_check(%L,%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  'https://cedar-lane.example/photos/a.jpg',(select lease_token from last_try),'fetch_failed'),'the fourth try fails');
reset role;
update public.brand_photo_checks set available_at = now() - interval '1 day' where url='https://cedar-lane.example/photos/a.jpg';
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select is((select count(*)::int from public.claim_photo_checks(5) where url='https://cedar-lane.example/photos/a.jpg'),0,
  'a photo whose fourth try failed is not claimed');
reset role;
select private.queue_photo_check('00000000-0000-4000-8000-000000000101','https://cedar-lane.example/photos/a.jpg');
select results_eq($$select status, attempts from public.brand_photo_checks where url='https://cedar-lane.example/photos/a.jpg'$$,
  $$values ('pending'::text, 0)$$,'a photo out of tries is queued afresh when its source keeps it again');

-- Sample answers are checked again once a real model runs.
delete from public.brand_photo_checks;
select private.queue_photo_check('00000000-0000-4000-8000-000000000101','https://cedar-lane.example/photos/sample.jpg');
select private.queue_photo_check('00000000-0000-4000-8000-000000000101','https://cedar-lane.example/photos/model.jpg');
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
create temp table both_rows as select * from public.claim_photo_checks(2);
select public.finish_photo_check(b.tenant_id, b.url, b.lease_token,
  pg_temp.clean() || case when b.url like '%sample%' then '{"checkedBy":"sample"}'::jsonb else '{}'::jsonb end)
  from both_rows b;
select is((select count(*)::int from public.claim_photo_checks(5)),0,'without a real model, finished photos are never claimed');
select results_eq($$select url from public.claim_photo_checks(5, true)$$,
  $$values ('https://cedar-lane.example/photos/sample.jpg'::text)$$,
  'with a real model, a sample answer is claimed again and a model answer never');
reset role;

-- Catalog pictures: a new product queues its picture; the 24 best sellers
-- go before the rest. (Klaviyo catalog rows need a catalog run; the shape
-- rule is lifted inside this rolled-back test only.)
delete from public.brand_photo_checks;
alter table public.products drop constraint products_klaviyo_shape;
insert into public.products(tenant_id, title, url, stock_observed_at, source, external_id, image_url, bestseller_rank, created_at)
  select '00000000-0000-4000-8000-000000000102', 'Sample item '||n, 'https://north-shore.example/p/'||n, now(), 'klaviyo',
    'ext-'||n, 'https://north-shore.example/img/'||n||'.jpg', n, now()
  from generate_series(1,25) n;
select is((select count(*)::int from public.brand_photo_checks where tenant_id='00000000-0000-4000-8000-000000000102'),25,
  'a new product queues its picture');
select results_eq($$select priority::int from public.brand_photo_checks
  where url in ('https://north-shore.example/img/1.jpg','https://north-shore.example/img/25.jpg') order by url$$,
  $$values (1),(2)$$,'a best seller ranks before a picture outside the top 24');
update public.brand_photo_checks set available_at = now() - interval '1 hour'
  where url = 'https://north-shore.example/img/25.jpg';
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select results_eq($$select url from public.claim_photo_checks(1)$$,
  $$values ('https://north-shore.example/img/1.jpg'::text)$$,'best sellers are checked before older, lower pictures');
reset role;

-- A removed photo that was never checked is dropped (nothing is paid for it).
update public.products set image_url = 'https://north-shore.example/img/new.jpg'
  where tenant_id='00000000-0000-4000-8000-000000000102' and external_id='ext-25';
select is((select status from public.brand_photo_checks where url='https://north-shore.example/img/new.jpg'),'pending',
  'a changed picture is queued');
select is((select count(*)::int from public.brand_photo_checks where url='https://north-shore.example/img/25.jpg'),0,
  'the old picture''s pending check is gone');

select * from finish();
rollback;
