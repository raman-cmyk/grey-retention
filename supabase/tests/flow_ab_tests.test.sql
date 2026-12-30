begin;
select no_plan();

-- ABT-001: tests inside the flows GROS builds. Workspace 101: owner ...01,
-- staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create temporary table ab(k text primary key,v text not null);
grant all on ab to authenticated,service_role;

select ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.flow_ab_tests'::regclass,'public.ab_test_ideas'::regclass)),'both tables have RLS');
select ok(not bool_or(has_table_privilege(r,x,p)),'nobody writes them directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['public.flow_ab_tests','public.ab_test_ideas']) x, unnest(array['insert','update','delete']) p;
select ok(not bool_or(has_table_privilege('anon',x,'select')),'visitors read nothing') from unnest(array['public.flow_ab_tests','public.ab_test_ideas']) x;
select ok(not bool_or(has_function_privilege(r,f,'execute')),'no browser role records a result')
  from unnest(array['anon','authenticated']) r, unnest(array[
    'public.count_flow_ab_test(uuid,uuid,timestamptz,jsonb)','public.end_flow_ab_test(uuid,uuid,text,text,jsonb)',
    'public.keep_flow_ab_test_side(uuid,uuid,text,uuid)','public.save_ab_test_ideas(uuid,jsonb,uuid)','private.flow_ab_test_closed(uuid,uuid)']) f;
select ok(not bool_or(has_function_privilege('anon',f,'execute')),'visitors make no test')
  from unnest(array['public.set_flow_ab_test(uuid,uuid,text,jsonb)','public.remove_flow_ab_test(uuid,uuid)']) f;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
insert into ab values('flow',public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003001','cart','[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":1},{"reference":"00000000-0000-4000-8000-000000002102","waitHours":24}]')::text);

-- Who may make one.
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok(format($$select public.set_flow_ab_test('00000000-0000-4000-8000-000000000101',%L,'subject','{}')$$,(select v from ab where k='flow')),'42501',null,'staff make no test');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok(format($$select public.set_flow_ab_test('00000000-0000-4000-8000-000000000101',%L,'subject','{}')$$,(select v from ab where k='flow')),'42501',null,'nor another store’s owner');
select throws_ok(format($$select public.set_flow_ab_test('00000000-0000-4000-8000-000000000102',%L,'subject','{}')$$,(select v from ab where k='flow')),'PT409',null,'nor through their own workspace');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok(format($$select public.set_flow_ab_test('00000000-0000-4000-8000-000000000101',%L,'timing','{}')$$,(select v from ab where k='flow')),'22023',null,'only an offer or a subject');
select throws_ok(format($$select public.set_flow_ab_test('00000000-0000-4000-8000-000000000101',%L,'offer','[]')$$,(select v from ab where k='flow')),'22023',null,'the change is an object');
insert into ab values('old',public.set_flow_ab_test('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='flow'),'subject','{"subject":"One"}')::text);
insert into ab values('test',public.set_flow_ab_test('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='flow'),'subject','{"subject":"Two"}')::text);
select is((select string_agg(change->>'subject',',') from public.flow_ab_tests),'Two','a second one takes the place of the first');
select is((select flow_kind from public.flow_ab_tests),'cart','with the kind of its flow');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select count(*) from public.flow_ab_tests),1::bigint,'staff see it');
select throws_ok(format($$select public.remove_flow_ab_test('00000000-0000-4000-8000-000000000101',%L)$$,(select v from ab where k='test')),'42501',null,'and cannot remove it');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*) from public.flow_ab_tests),0::bigint,'another store does not see it');

select throws_ok(format($$select public.remove_flow_ab_test('00000000-0000-4000-8000-000000000101',%L)$$,(select v from ab where k='test')),'42501',null,'nor removes it');
select lives_ok(format($$select public.remove_flow_ab_test('00000000-0000-4000-8000-000000000102',%L)$$,(select v from ab where k='test')),'through their own workspace there is nothing to remove');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*) from public.flow_ab_tests),1::bigint,'and it is still there');
select public.remove_flow_ab_test('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='test'));
select is((select count(*) from public.flow_ab_tests),0::bigint,'its owner removes it');
delete from ab where k='test';
insert into ab values('test',public.set_flow_ab_test('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='flow'),'subject','{"subject":"Two"}')::text);
-- No browser role records, also when it holds the function.
set local role service_role;
select throws_ok(format($$select public.end_flow_ab_test('00000000-0000-4000-8000-000000000101',%L,'b','x',null)$$,(select v from ab where k='test')),'42501',null,'a person’s token never records an answer');

-- Nothing is counted before the flow is in Klaviyo.
set local role service_role;
select pg_temp.as_worker();
select is(public.count_flow_ab_test('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='test'),now(),null),false,'a flow that is not in Klaviyo starts no test');
select is(public.end_flow_ab_test('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='test'),'b','x',null),false,'a test that never started has no answer');

select is(public.keep_flow_ab_test_side('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='test'),'b','00000000-0000-4000-8000-000000000001'),false,'nor is a side chosen');

-- A save that is under way holds the test.
reset role;
update public.client_design_jobs set status='awaiting_approval'
where campaign_id in (select campaign_id from public.journey_flow_messages where flow_id=(select v::uuid from ab where k='flow'));
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
insert into ab values('tok',public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='flow'))->>'token');
select throws_ok(format($$select public.set_flow_ab_test('00000000-0000-4000-8000-000000000101',%L,'subject','{"subject":"Three"}')$$,(select v from ab where k='flow')),'PT409','This flow is in Klaviyo','a test does not change under a save');
select throws_ok(format($$select public.remove_flow_ab_test('00000000-0000-4000-8000-000000000101',%L)$$,(select v from ab where k='test')),'PT409','This flow is in Klaviyo','nor does it go');
set local role service_role;
select pg_temp.as_worker();
select public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='flow'),(select v::uuid from ab where k='tok'),'saved','Flw1','');

-- The numbers, and one answer that stays.
select throws_ok(format($$select public.count_flow_ab_test('00000000-0000-4000-8000-000000000101',%L,now()+interval '1 day',null)$$,(select v from ab where k='test')),'22023',null,'no start in the future');
select is(public.count_flow_ab_test('00000000-0000-4000-8000-000000000102',(select v::uuid from ab where k='test'),now(),null),false,'not through another workspace');
select is(public.count_flow_ab_test('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='test'),now()-interval '3 days','{"a":1}'),true,'it started');
select is(public.count_flow_ab_test('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='test'),now(),null),true,'a later look');
select ok((select started_at<now()-interval '2 days' and counts='{"a":1}'::jsonb from public.flow_ab_tests),'keeps the first start and the last known numbers');
select throws_ok(format($$select public.end_flow_ab_test('00000000-0000-4000-8000-000000000101',%L,'c','x',null)$$,(select v from ab where k='test')),'22023',null,'an answer is a, b, none or stopped');
select is(public.end_flow_ab_test('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='test'),'b','B won','{"a":2}'),true,'B did better');
select is(public.end_flow_ab_test('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='test'),'a','A won',null),false,'an answer is given once');
select is(public.count_flow_ab_test('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='test'),now(),'{"a":3}'),false,'and keeps its numbers');
select throws_ok(format($$select public.keep_flow_ab_test_side('00000000-0000-4000-8000-000000000101',%L,'b','00000000-0000-4000-8000-000000000005')$$,(select v from ab where k='test')),'42501',null,'only in an owner’s name');
select is(public.keep_flow_ab_test_side('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='test'),'b','00000000-0000-4000-8000-000000000001'),true,'the owner uses B');
select is((select concat_ws(' ',kept,outcome,reason) from public.flow_ab_tests),'b b B won','and the answer stays as it was');

-- A paused save: open until Klaviyo was asked for the flow.
reset role;
update public.flow_ab_tests set outcome=null,ended_at=null,kept=null,reason='';
set local role service_role;
select pg_temp.as_worker();
select is(public.keep_flow_ab_test_side('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='test'),'a','00000000-0000-4000-8000-000000000001'),true,'a side is chosen while it runs');
select is((select concat_ws(' ',kept,outcome,reason) from public.flow_ab_tests),'a stopped You ended it before there was an answer.','which ends the test without an answer');
reset role;
update public.journey_flow_saves set state='paused',klaviyo_flow_id=null,progress='{"asked":{"flow":"2026-12-01T00:00:00Z"}}';
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok(format($$select public.set_flow_ab_test('00000000-0000-4000-8000-000000000101',%L,'subject','{}')$$,(select v from ab where k='flow')),'PT409',null,'no new test while the flow may be in Klaviyo');
reset role;
update public.journey_flow_saves set progress='{"asked":{"flow":""}}';
update public.flow_ab_tests set outcome=null,ended_at=null,kept=null,reason='';
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',(select v::uuid from ab where k='flow'));
select is((select concat_ws(' ',outcome,reason) from public.flow_ab_tests),'stopped The flow was deleted.','a test that ran ends with its flow');

-- The ideas.
set local role service_role;
select pg_temp.as_worker();
select throws_ok($$select public.save_ab_test_ideas('00000000-0000-4000-8000-000000000101','[]','00000000-0000-4000-8000-000000000004')$$,'42501',null,'no ideas in the name of another owner');
select lives_ok($$select public.save_ab_test_ideas('00000000-0000-4000-8000-000000000101','[]','00000000-0000-4000-8000-000000000001')$$,'ideas are kept');
select lives_ok($$select public.save_ab_test_ideas('00000000-0000-4000-8000-000000000101','[{"a":1}]','00000000-0000-4000-8000-000000000001')$$,'and replaced');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select ideas from public.ab_test_ideas),'[{"a":1}]'::jsonb,'the store sees its last ideas');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*) from public.ab_test_ideas),0::bigint,'another store does not');

select * from finish();
rollback;
