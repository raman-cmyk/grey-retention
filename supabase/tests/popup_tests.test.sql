begin;
select plan(44);

-- POP-AUTO-103: the self-optimizing loop's tests. Workspace 101: owner
-- ...01. Workspace 102: owner ...04. The seed publishes the nine-card style.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.payload() returns jsonb language sql as $$
  select jsonb_build_object('markup','<div class="gros-root">Hi</div>','styles','.gros-root{color:red}',
    'display',jsonb_build_object('delaySeconds',5),'origins',jsonb_build_array('https://shop.example.com'),
    'claimsDiscount',false,'reward',null,'list',jsonb_build_object('id','LIST1','optIn','single'),
    'sms',jsonb_build_object('enabled',false))
$$;
create function pg_temp.challenger() returns jsonb language sql as $$
  select jsonb_build_object('markup','<div class="gros-root">B</div>','styles','.gros-root{color:blue}','display',jsonb_build_object('delaySeconds',20))
$$;
create function pg_temp.live_others(t uuid, p uuid) returns uuid[] language sql as $$
  select coalesce(array_agg(id), '{}') from public.brand_popups where tenant_id = t and status = 'published' and id <> p
$$;
create function pg_temp.hex(n integer) returns text language sql as $$ select lpad(to_hex(n), 32, '0') $$;
create function pg_temp.ip(c text) returns text language sql as $$ select repeat(c, 64) $$;
create function pg_temp.event(test uuid, arm text, kind text, visitor text, ip text, signup uuid default null) returns boolean
language sql as $$
  select public.record_popup_test_event(current_setting('test.pub'), test, arm, kind, visitor, 'https://shop.example.com', ip, signup)
$$;

select ok(not bool_or(has_table_privilege(r,t,p)),'browser roles cannot write '||t)
  from unnest(array['public.popup_tests','public.popup_test_events','public.popup_test_backoffs']) t,
    unnest(array['anon','authenticated']) r, unnest(array['insert','update','delete']) p group by t;
select ok(bool_and(relrowsecurity),'row level security is on') from pg_class
  where oid in ('public.popup_tests'::regclass,'public.popup_test_events'::regclass,'public.popup_test_backoffs'::regclass);
select ok(not bool_or(has_function_privilege('authenticated',f,'execute')),'members cannot run the optimizer''s commands')
  from unnest(array['public.start_popup_test(uuid,uuid,text,integer,jsonb,text,jsonb)',
    'public.finish_popup_test(uuid,text,numeric,numeric,text,jsonb,jsonb)',
    'public.record_popup_test_event(text,uuid,text,text,text,text,text,uuid)','public.popup_test_counts(uuid)',
    'public.record_popup_event(text,text,text,text,text)','public.popup_worker_live(uuid,integer)',
    'public.popup_worker_read(uuid,uuid)','public.rest_popup_test_area(uuid,uuid,text)']) f;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.pop',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Test popup','{}')::text,true)) x;
select null from (select public.go_live_brand_popup('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,1,pg_temp.payload(),
  pg_temp.live_others('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid))) x;
select null from (select set_config('test.pub',(select public_id from public.brand_popups where id=current_setting('test.pop')::uuid),true)) x;
-- Another workspace's live popup, for a test id that is not its own.
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select null from (select set_config('test.other',public.create_brand_popup('00000000-0000-4000-8000-000000000102',
  '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Other popup','{}')::text,true)) x;
select null from (select public.go_live_brand_popup('00000000-0000-4000-8000-000000000102',
  current_setting('test.other')::uuid,1,pg_temp.payload(),
  pg_temp.live_others('00000000-0000-4000-8000-000000000102',current_setting('test.other')::uuid))) x;
select null from (select set_config('test.otherpub',(select public_id from public.brand_popups where id=current_setting('test.other')::uuid),true)) x;

-- The workers read the popup tables only through their own functions.
set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok(format('select public.popup_worker_read(%L,%L)','00000000-0000-4000-8000-000000000101',current_setting('test.pop')),
  '42501',null,'the worker reads need the server''s own role in the token');
select pg_temp.as_worker();
select is(public.popup_worker_read('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid)->'popup'->>'status',
  'published','the optimizer and monitor can read a live popup');
select ok(public.popup_worker_read('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid)->'version' ? 'compiled',
  'with its template version');
select ok(public.popup_worker_live(null,200) @> jsonb_build_array(jsonb_build_object('id',current_setting('test.pop'),
  'tenant','00000000-0000-4000-8000-000000000101')),'the live popups are listed in id order');

select null from (select set_config('test.t',public.start_popup_test('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,'headline',1,'{"values":{"heading":"B"}}','Headline: B',pg_temp.challenger())::text,true)) x;
select throws_ok(format('select public.start_popup_test(%L,%L,%L,1,%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),'photo','{}','Photo','{"markup":"<div>","styles":"","display":{}}'),'PT409',null,'one test at a time');
select throws_ok(format('select public.start_popup_test(%L,%L,%L,2,%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),'photo','{}','Photo','{"markup":"<div>","styles":"","display":{}}'),'PT409',null,'never against another revision');
select is((public.popup_public_config(current_setting('test.pub'))->'test'->>'id'),current_setting('test.t'),
  'the storefront gets the running test');
select is(pg_temp.event(current_setting('test.t')::uuid,'b','exposure',pg_temp.hex(1),pg_temp.ip('1')),true,
  'a visitor counts in their arm');
select is(pg_temp.event(current_setting('test.t')::uuid,'b','exposure',pg_temp.hex(1),pg_temp.ip('1')),false,
  'the same visitor counts once');
select is(public.record_popup_test_event(current_setting('test.pub'),current_setting('test.t')::uuid,'b','exposure',pg_temp.hex(2),
  'https://other.example.com',pg_temp.ip('1')),false,'another website does not count');
select is(public.record_popup_test_event(current_setting('test.otherpub'),current_setting('test.t')::uuid,'b','exposure',pg_temp.hex(3),
  'https://shop.example.com',pg_temp.ip('1')),false,'another popup''s test id does not count');
select is(pg_temp.event(current_setting('test.t')::uuid,'b','signup',pg_temp.hex(1),pg_temp.ip('1'),gen_random_uuid()),false,
  'a sign-up counts only for a real sign-up of this popup');
select null from (select set_config('test.s',(public.record_popup_signup(current_setting('test.pub'),gen_random_uuid(),'ana@example.com',
  repeat('e',64),null,false,'I agree to get emails.',null,'https://shop.example.com',pg_temp.ip('9'))->>'id'),true)) x;
select is(pg_temp.event(current_setting('test.t')::uuid,'a','signup',pg_temp.hex(1),pg_temp.ip('1'),current_setting('test.s')::uuid),false,
  'a sign-up counts only for a visitor exposed in that arm');
select is(pg_temp.event(current_setting('test.t')::uuid,'b','signup',pg_temp.hex(1),pg_temp.ip('1'),current_setting('test.s')::uuid),true,
  'the exposed visitor''s new sign-up counts');
select is(pg_temp.event(current_setting('test.t')::uuid,'b','signup',pg_temp.hex(4),pg_temp.ip('1'),current_setting('test.s')::uuid),false,
  'one sign-up counts once');
select is((select count(*)::integer from generate_series(10,34) i
  where pg_temp.event(current_setting('test.t')::uuid,'a','exposure',pg_temp.hex(i),pg_temp.ip('2'))),20,
  'one connection counts at most 20 times in 10 minutes');
select is(public.popup_test_counts(current_setting('test.t')::uuid),'{"viewsA":20,"signupsA":0,"viewsB":1,"signupsB":1}'::jsonb,
  'the counts are per arm: exposed visitors and their sign-ups');
select is((select count(*)::integer from generate_series(1,35) i where public.record_popup_event(current_setting('test.pub'),'view',
  'view:'||pg_temp.hex(i)||':2026-12-15','https://shop.example.com',pg_temp.ip('3'))),30,'views from one connection are limited too');

select throws_ok(format('select public.finish_popup_test(%L,%L,0.99,0.5,%L,%L,%L)',current_setting('test.t'),'won','better',
  '{"values":{}}','{"markup":"<div>","styles":"","display":{},"origins":[],"claimsDiscount":false}'),'23514',null,
  'a winner is published only with a valid payload');
select throws_ok(format('select public.finish_popup_test(%L,%L,0.99,0.5,%L,%L,%L)',current_setting('test.t'),'won','better',
  (public.popup_worker_read('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid)->'popup'->'content')::text,
  (pg_temp.payload()||'{"list":{"id":"LIST2","optIn":"single"}}')::text),'23514',null,
  'a winner never changes the list, offer, websites or consent');
select is(public.finish_popup_test(current_setting('test.t')::uuid,'won',0.99,0.66,'The new version got more sign-ups.',
  public.popup_worker_read('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid)->'popup'->'content',pg_temp.payload()),
  true,'a winner is promoted');
select is((public.popup_public_config(current_setting('test.pub'))->>'revision'),'2','the winner is a new published revision');
select is((select views_a||' '||signups_a||' '||views_b||' '||signups_b from public.popup_tests where id=current_setting('test.t')::uuid),
  '20 0 1 1','the database keeps its own final counts');
select is((select count(*)::integer from public.popup_test_events where test_id=current_setting('test.t')::uuid),0,
  'and deletes the finished test''s visitor events');
select is(public.finish_popup_test(current_setting('test.t')::uuid,'lost',0.5,0,'x'),false,'a finished test cannot finish again');
select is(public.popup_public_config(current_setting('test.pub'))->'test','null'::jsonb,'no test after it ends');
select lives_ok(format('select public.rest_popup_test_area(%L,%L,%L)','00000000-0000-4000-8000-000000000101',current_setting('test.pop'),'button'),
  'an area GROS could not make a usable change for rests');
select ok(public.popup_worker_read('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid)->'resting' ? 'button',
  'and the optimizer sees it resting');

select ok(has_table_privilege('service_role','public.popup_tests','select')
  and has_table_privilege('service_role','public.tenants','select'),
  'the optimizer reads its tests and the store''s name directly');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'record_popup_event' and p.pronargs = 4),
  'the old view command without the connection limit is gone');

-- A change in how visitors get the code stops the running test.
select null from (select set_config('test.t2',public.start_popup_test('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,'photo',2,'{"photo":"x"}','Photo',
  '{"markup":"<div class=\"gros-root\">C</div>","styles":"","display":{}}')::text,true)) x;
select is(pg_temp.event(current_setting('test.t2')::uuid,'a','exposure',pg_temp.hex(77),pg_temp.ip('5')),true,
  'the next test counts its visitors');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok(format('select public.go_live_brand_popup(%L,%L,2,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),(pg_temp.payload()||'{"success":{"showCode":true}}')::text,
  pg_temp.live_others('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid)::text),
  'the owner publishes the same version with the code on screen');
set local role service_role;
select pg_temp.as_worker();
select is((select status||' '||views_a from public.popup_tests where id=current_setting('test.t2')::uuid),'stopped 1',
  'the running test stops, with its counts kept');
select is((select count(*)::integer from public.popup_test_events where test_id=current_setting('test.t2')::uuid),0,
  'and its visitor events are deleted');

-- Connection hashes are cleared after a day.
reset role;
update public.popup_events set created_at = now() - interval '2 days' where popup_id = current_setting('test.pop')::uuid;
set local role service_role;
select pg_temp.as_worker();
select ok(public.clear_popup_ip_hashes() > 0,'old connection hashes are cleared');
reset role;
select is((select count(*)::integer from public.popup_events where popup_id = current_setting('test.pop')::uuid
  and ip_hash is not null),0,'none is kept after a day');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select h->>'viewsB' from jsonb_array_elements(public.brand_popup_tests('00000000-0000-4000-8000-000000000101')
  ->current_setting('test.pop')->'history') h where h->>'status' = 'won'),'1',
  'the owner sees the test with its real counts');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select public.brand_popup_tests('00000000-0000-4000-8000-000000000101')$$,'42501',null,'another workspace cannot read it');
select is((select count(*)::integer from public.popup_tests where popup_id=current_setting('test.pop')::uuid),0,'nor see its tests');

select * from finish();
rollback;
