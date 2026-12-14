begin;
select plan(19);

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

select ok(not bool_or(has_table_privilege(r,t,p)),'browser roles cannot write '||t)
  from unnest(array['public.popup_tests','public.popup_test_events']) t,
    unnest(array['anon','authenticated']) r, unnest(array['insert','update','delete']) p group by t;
select ok(bool_and(relrowsecurity),'row level security is on') from pg_class
  where oid in ('public.popup_tests'::regclass,'public.popup_test_events'::regclass);
select ok(not bool_or(has_function_privilege('authenticated',f,'execute')),'members cannot run the optimizer''s commands')
  from unnest(array['public.start_popup_test(uuid,uuid,text,integer,jsonb,text,jsonb)',
    'public.finish_popup_test(uuid,text,jsonb,numeric,numeric,text,jsonb,jsonb)',
    'public.record_popup_test_event(text,uuid,text,text,text,text)','public.popup_test_counts(uuid)']) f;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.pop',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Test popup','{}')::text,true)) x;
select null from (select public.go_live_brand_popup('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,1,pg_temp.payload(),true)) x;
select null from (select set_config('test.pub',(select public_id from public.brand_popups where id=current_setting('test.pop')::uuid),true)) x;

set local role service_role;
select pg_temp.as_worker();
select null from (select set_config('test.t',public.start_popup_test('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,'headline',1,'{"values":{"heading":"B"}}','Headline: B',pg_temp.challenger())::text,true)) x;
select throws_ok(format('select public.start_popup_test(%L,%L,%L,1,%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),'photo','{}','Photo','{"markup":"<div>","styles":"","display":{}}'),'PT409',null,'one test at a time');
select throws_ok(format('select public.start_popup_test(%L,%L,%L,2,%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),'photo','{}','Photo','{"markup":"<div>","styles":"","display":{}}'),'PT409',null,'never against another revision');
select is((public.popup_public_config(current_setting('test.pub'))->'test'->>'id'),current_setting('test.t'),
  'the storefront gets the running test');
select is(public.record_popup_test_event(current_setting('test.pub'),current_setting('test.t')::uuid,'b','view','view:aaaaaaaa:1','https://shop.example.com'),
  true,'a view counts in its arm');
select is(public.record_popup_test_event(current_setting('test.pub'),current_setting('test.t')::uuid,'b','view','view:aaaaaaaa:1','https://shop.example.com'),
  false,'the same view counts once');
select is(public.record_popup_test_event(current_setting('test.pub'),current_setting('test.t')::uuid,'b','view','view:bbbbbbbb:1','https://other.example.com'),
  false,'another website does not count');
select is(public.popup_test_counts(current_setting('test.t')::uuid)->>'viewsB','1','the counts are per arm');
select throws_ok(format('select public.finish_popup_test(%L,%L,%L,0.99,0.5,%L,%L,%L)',current_setting('test.t'),'won','{}','better',
  '{"values":{}}','{"markup":"<div>","styles":"","display":{},"origins":[],"claimsDiscount":false}'),'23514',null,
  'a winner is published only with a valid payload');
select is(public.finish_popup_test(current_setting('test.t')::uuid,'won','{"viewsA":600,"signupsA":30,"viewsB":600,"signupsB":50}',
  0.99,0.66,'The new version got more sign-ups.','{"values":{"heading":"B"}}',pg_temp.payload()),true,'a winner is promoted');
select is((select revision||' '||published_revision||' '||(content->'values'->>'heading') from public.brand_popups
  where id=current_setting('test.pop')::uuid),'2 2 B','the winner is a new published revision');
select is(public.finish_popup_test(current_setting('test.t')::uuid,'lost','{}',0.5,0,'x'),false,'a finished test cannot finish again');
select is(public.popup_public_config(current_setting('test.pub'))->'test','null'::jsonb,'no test after it ends');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((public.brand_popup_tests('00000000-0000-4000-8000-000000000101')->current_setting('test.pop')->'history'->0->>'status'),'won',
  'the owner sees the win');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select public.brand_popup_tests('00000000-0000-4000-8000-000000000101')$$,'42501',null,'another workspace cannot read it');
select is((select count(*)::integer from public.popup_tests where popup_id=current_setting('test.pop')::uuid),0,'nor see its tests');

select * from finish();
rollback;
