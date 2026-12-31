begin;
select plan(37);

-- POP-OFFER-TEST-001: one offer against another in a live popup. Workspace
-- 101: owner ...01, staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.reward(n integer) returns jsonb language sql as $$
  select jsonb_build_object('codeId','00000000-0000-4000-8000-00000000d0'||n,'code','SAVE'||n,'percent',n)
$$;
create function pg_temp.payload() returns jsonb language sql as $$
  select jsonb_build_object('markup','<div class="gros-root">Hi</div>','styles','.gros-root{color:red}',
    'display',jsonb_build_object('delaySeconds',5),'origins',jsonb_build_array('https://shop.example.com'),
    'claimsDiscount',true,'reward',pg_temp.reward(10),'list',jsonb_build_object('id','LIST1','optIn','single'),
    'sms',jsonb_build_object('enabled',false),'success',jsonb_build_object('showCode',false))
$$;
create function pg_temp.start(change jsonb default '{}', b jsonb default pg_temp.reward(15), a jsonb default pg_temp.reward(10),
  rev integer default 1, t uuid default '00000000-0000-4000-8000-000000000101') returns uuid language sql as $$
  select public.start_popup_offer_test(t, current_setting('test.pop')::uuid, rev, 'Offer: 15% against 10%',
    jsonb_build_object('markup','<div class="gros-root">B</div>','styles','','display',jsonb_build_object('delaySeconds',5)) || change,
    jsonb_build_object('a',jsonb_build_object('reward',a,'label','10% off','showCode',false),
      'b',jsonb_build_object('reward',b,'label','15% off','showCode',false)))
$$;
create function pg_temp.config() returns jsonb language sql as $$
  select public.popup_public_config(current_setting('test.pub'))->'test'
$$;
create function pg_temp.hex(n integer) returns text language sql as $$ select lpad(to_hex(n), 32, '0') $$;

insert into public.brand_offers(tenant_id,max_discount_percent) values ('00000000-0000-4000-8000-000000000101',15)
  on conflict (tenant_id) do update set max_discount_percent = 15;
insert into public.discount_codes(id,tenant_id,code,percent)
  select ('00000000-0000-4000-8000-00000000d0'||n)::uuid,'00000000-0000-4000-8000-000000000101','SAVE'||n,n from unnest(array[10,15,20]) n;

select ok(not bool_or(has_function_privilege(r,f,'execute')),'members cannot run the server''s commands')
  from unnest(array['anon','authenticated']) r, unnest(array['public.popup_offer_test_promise(text,uuid,text)',
    'public.finish_popup_offer_test(uuid,text,numeric,numeric,text)','public.claim_popup_offer_orders(integer)',
    'public.save_popup_offer_orders(uuid,jsonb)']) f;
select ok(not has_function_privilege('anon','public.start_popup_offer_test(uuid,uuid,integer,text,jsonb,jsonb)','execute')
  and not has_function_privilege('anon','public.stop_popup_offer_test(uuid,uuid)','execute'),'a visitor cannot start or stop a test');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.pop',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Offer popup','{}')::text,true)) x;
select throws_ok('select pg_temp.start()','PT409',null,'a popup that is not live has no test');
select null from (select public.go_live_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,1,pg_temp.payload(),
  array(select id from public.brand_popups where tenant_id='00000000-0000-4000-8000-000000000101' and status='published'
    and id<>current_setting('test.pop')::uuid))) x;
select null from (select set_config('test.pub',(select public_id from public.brand_popups where id=current_setting('test.pop')::uuid),true)) x;

-- Who, and what.
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok('select pg_temp.start()','42501',null,'staff cannot start one');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok('select pg_temp.start()','42501',null,'another workspace''s owner cannot');
select throws_ok($$select pg_temp.start(t => '00000000-0000-4000-8000-000000000102')$$,'P0002',null,'not even through their own workspace');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok('select pg_temp.start(rev => 2)','PT409',null,'only against the live version');
select throws_ok('select pg_temp.start(b => pg_temp.reward(20))','23514',null,'an offer above the owner''s limit is refused');
select throws_ok('select pg_temp.start(b => null)','23514',null,'the second side must be a real offer');
select throws_ok('select pg_temp.start(b => pg_temp.reward(10))','23514',null,'an offer is not tested against itself');
select throws_ok('select pg_temp.start(a => pg_temp.reward(15), b => pg_temp.reward(10))','PT409',null,'the first offer is the live one');
select throws_ok($$select pg_temp.start('{"display":{"delaySeconds":1}}')$$,'23514',null,'only the offer changes, not when it opens');
select throws_ok($$select pg_temp.start('{"reward":{"code":"X"}}')$$,'23514',null,'nothing else travels to visitors');

-- GROS's own test makes room.
set local role service_role;
select pg_temp.as_worker();
select null from (select set_config('test.own',public.start_popup_test('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,
  'headline',1,'{"values":{"heading":"B"}}','Headline','{"markup":"<div>","styles":"","display":{}}')::text,true)) x;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.t',pg_temp.start()::text,true)) x;
select is((select status from public.popup_tests where id=current_setting('test.own')::uuid),'stopped','GROS''s own test stops for the owner''s');
select is((select status||' '||area from public.popup_tests where id=current_setting('test.t')::uuid),'running offer','the owner''s test runs');
select throws_ok('select pg_temp.start()','PT409',null,'one test at a time');

-- What visitors get.
set local role service_role;
select pg_temp.as_worker();
select is(pg_temp.config()->>'offer','true','the storefront knows it is an offer test');
select ok(not (pg_temp.config()::text like '%SAVE15%'),'the second code is never sent before a sign-up');
select is(public.popup_offer_test_promise(current_setting('test.pub'),current_setting('test.t')::uuid,'b')->'reward',pg_temp.reward(15),
  'side b is promised the second offer');
select is(public.popup_offer_test_promise(current_setting('test.pub'),current_setting('test.t')::uuid,'a')->'reward',pg_temp.reward(10),
  'side a the first');
select is(public.popup_offer_test_promise('another',current_setting('test.t')::uuid,'b'),null,'a test belongs to its own popup');

-- The second offer ends: not shown, and not given to a page left open.
reset role;
update public.brand_offers set max_discount_percent = 12 where tenant_id = '00000000-0000-4000-8000-000000000101';
set local role service_role;
select is(pg_temp.config(),'null'::jsonb,'an offer above the limit is not shown any more');
select is(public.popup_offer_test_promise(current_setting('test.pub'),current_setting('test.t')::uuid,'b'),'{"gone": true}'::jsonb,'nor given');
reset role;
update public.brand_offers set max_discount_percent = 15 where tenant_id = '00000000-0000-4000-8000-000000000101';
set local role service_role;

-- A counted sign-up keeps its side.
select null from (select public.record_popup_test_event(current_setting('test.pub'),current_setting('test.t')::uuid,'b','exposure',
  pg_temp.hex(1),'https://shop.example.com',repeat('a',64),null)) x;
select null from (select set_config('test.signup',public.record_popup_signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000000aa',
  'visitor@example.com',repeat('b',64),null,false,'Yes, email me',null,'https://shop.example.com',repeat('a',64),'{}')->>'id',true)) x;
select null from (select public.record_popup_test_event(current_setting('test.pub'),current_setting('test.t')::uuid,'b','signup',
  pg_temp.hex(1),'https://shop.example.com',repeat('a',64),current_setting('test.signup')::uuid)) x;
reset role;
select is((select offer_test::text||offer_test_arm from public.popup_signups where id=current_setting('test.signup')::uuid),
  current_setting('test.t')||'b','the sign-up keeps which offer it got');
set local role service_role;
select is((public.claim_popup_offer_orders(5)->0->'people'->0)->>'email','visitor@example.com','its orders can be looked up');
select is(public.claim_popup_offer_orders(5),'[]'::jsonb,'and not again for six hours');
select null from (select public.save_popup_offer_orders(current_setting('test.t')::uuid,
  '{"a":{"people":0,"orders":0,"value":0},"b":{"people":1,"orders":1,"value":5000},"currency":"USD"}')) x;
select is(public.finish_popup_offer_test(current_setting('test.t')::uuid,'won',0.99,0.5,'15% off got more sign-ups.'),true,'it ends with an answer');
select is(public.finish_popup_offer_test(current_setting('test.t')::uuid,'lost',0.01,0,'x'),false,'only once');
select is(pg_temp.config(),'null'::jsonb,'every new visitor gets the live offer again');
select is(public.popup_offer_test_promise(current_setting('test.pub'),current_setting('test.t')::uuid,'b')->'reward',pg_temp.reward(15),
  'a page left open still gives what it promised');

-- What the owner reads.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select published_revision::text||(published_payload->'reward'->>'code') from public.brand_popups where id=current_setting('test.pop')::uuid),
  '1SAVE10','the popup itself did not change');
select is((select h->'orders'->'b'->>'orders' from jsonb_array_elements(public.brand_popup_tests('00000000-0000-4000-8000-000000000101')
  ->current_setting('test.pop')->'history') h where h->>'id'=current_setting('test.t')),'1',
  'the owner sees the orders');
select is(public.brand_popup_tests('00000000-0000-4000-8000-000000000101')->current_setting('test.pop')->'lifts','[]'::jsonb,
  'and it is not counted as something GROS made better');
select null from (select set_config('test.t2',pg_temp.start()::text,true)) x;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.stop_popup_offer_test('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid)$$,'42501',null,'staff cannot stop one');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select public.stop_popup_offer_test('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid)$$,'42501',null,'nor another workspace');
select is((select count(*)::integer from public.popup_tests where popup_id=current_setting('test.pop')::uuid),0,'which sees none of it');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.stop_popup_offer_test('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid),true,'the owner stops one');

select * from finish();
rollback;
