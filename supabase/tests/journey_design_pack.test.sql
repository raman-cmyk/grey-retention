begin;
select no_plan();

-- FLOW-105: the store's design pack, and that a flow keeps the one it was
-- built with. Workspace 101: owner ...01, staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
select ok(not bool_or(has_function_privilege(r,'public.set_journey_design_pack(uuid,text)','execute')),'only an owner’s own session chooses a pack')
  from unnest(array['anon','service_role']) r;
select ok(not has_function_privilege('anon','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute')
  and not has_function_privilege('service_role','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute'),'the new Build command kept its limits');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.set_journey_design_pack('00000000-0000-4000-8000-000000000101','bold')$$,'42501',null,'staff cannot choose');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select public.set_journey_design_pack('00000000-0000-4000-8000-000000000101','bold')$$,'42501',null,'another store’s owner cannot choose');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.set_journey_design_pack('00000000-0000-4000-8000-000000000101','neon')$$,'22023',null,'only a known pack');
select throws_ok($$select public.set_journey_design_pack('00000000-0000-4000-8000-000000000101',null)$$,'22023',null,'a choice is needed');
select is((select count(*)::integer from public.journey_settings),0,'a refused choice leaves nothing behind');

-- A flow built before any choice carries none.
select lives_ok($$select public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000005001','cart','[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":1}]')$$,'a flow can be built without a pack');
reset role;
select is((select checkpoint->'journeyFlow'->'pack' from public.reference_campaigns where checkpoint#>>'{journeyFlow,kind}'='cart'),'null'::jsonb,'its email carries no pack');
update public.journey_flows set state='cancelled' where tenant_id='00000000-0000-4000-8000-000000000101';

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok($$select public.set_journey_design_pack('00000000-0000-4000-8000-000000000101','bold')$$,'the owner chooses');
select is((select design_pack||' '||smart_sending::text from public.journey_settings),'bold true','the choice leaves Smart Sending on');
select lives_ok($$select public.set_journey_smart_sending('00000000-0000-4000-8000-000000000101',false)$$,'the owner turns Smart Sending off');
select is((select design_pack from public.journey_settings),'bold','which leaves the pack as it was');
select lives_ok($$select public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000005002','cart','[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":1},{"reference":"00000000-0000-4000-8000-000000002102","waitHours":24}]')$$,'a flow is built');
select lives_ok($$select public.set_journey_design_pack('00000000-0000-4000-8000-000000000101','clean')$$,'the owner changes the choice');
select is((select design_pack||' '||smart_sending::text from public.journey_settings),'clean false','one row, changed in place');
reset role;
select is((select array_agg(distinct c.checkpoint#>>'{journeyFlow,pack}') from public.reference_campaigns c join public.journey_flow_messages m on m.campaign_id=c.id join public.journey_flows f on f.id=m.flow_id where f.state<>'cancelled'),array['bold'],'both emails keep the pack the flow was built with');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select design_pack from public.journey_settings),'clean','staff can read the choice');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.journey_settings),0,'another store cannot');
select throws_ok($$update public.journey_settings set design_pack='bold'$$,'42501',null,'nobody writes it past the command');

select * from finish();
rollback;
