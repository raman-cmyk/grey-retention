begin;
select no_plan();

-- FLOW-110: After order, three emails, beside the other flows. Workspace 101:
-- owner ...01, staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.build(request text) returns uuid language sql as $$
  select public.begin_journey_flow('00000000-0000-4000-8000-000000000101',request::uuid,'order','[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":0},{"reference":"00000000-0000-4000-8000-000000002102","waitHours":96},{"reference":"00000000-0000-4000-8000-000000002101","waitHours":336}]')
$$;
create temporary table made(v uuid);
grant all on made to authenticated;
select ok(not has_function_privilege('anon','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute')
  and not has_function_privilege('service_role','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute')
  and has_function_privilege('authenticated','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute'),'the Build command kept its limits');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007201')$$,'42501',null,'staff cannot build it');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007201')$$,'42501',null,'another store’s owner cannot either');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
insert into made values(pg_temp.build('00000000-0000-4000-8000-000000007201'));
select is(pg_temp.build('00000000-0000-4000-8000-000000007202'),(select v from made),'another click finds the one open After order');
reset role;
select is((select array_agg(wait_hours order by position) from public.journey_flow_messages where flow_id=(select v from made)),array[0,96,336],'the first email goes out at once, then day 4 and day 14');
select is((select array_agg(distinct c.checkpoint#>>'{journeyFlow,kind}') from public.reference_campaigns c join public.journey_flow_messages m on m.campaign_id=c.id where m.flow_id=(select v from made)),array['order'],'its emails say which flow they belong to');
select throws_ok($$update public.journey_flows set kind='other'$$,'23514',null,'no other kind can be stored');

select * from finish();
rollback;
