begin;
select no_plan();

-- FLOW-111: Win back and Last try, beside the other flows. Workspace 101:
-- owner ...01, staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.build(request text,kind text,first integer,second integer) returns uuid language sql as $$
  select public.begin_journey_flow('00000000-0000-4000-8000-000000000101',request::uuid,kind,jsonb_build_array(
    jsonb_build_object('reference','00000000-0000-4000-8000-000000002101','waitHours',first),
    jsonb_build_object('reference','00000000-0000-4000-8000-000000002102','waitHours',second)))
$$;
create temporary table made(kind text,v uuid);
grant all on made to authenticated;
select ok(not has_function_privilege('anon','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute')
  and not has_function_privilege('service_role','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute')
  and has_function_privilege('authenticated','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute'),'the Build command kept its limits');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007301','winback',2160,2328)$$,'42501',null,'staff cannot build it');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007301','lasttry',4320,4656)$$,'42501',null,'another store’s owner cannot either');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007301','lasttry',4320,5041)$$,'22023',null,'no email waits longer than 210 days');
insert into made values('winback',pg_temp.build('00000000-0000-4000-8000-000000007301','winback',2160,2328));
insert into made values('lasttry',pg_temp.build('00000000-0000-4000-8000-000000007301','lasttry',4320,4656));
select isnt((select v from made where kind='winback'),(select v from made where kind='lasttry'),'they are two flows');
select is(pg_temp.build('00000000-0000-4000-8000-000000007302','lasttry',4320,4656),(select v from made where kind='lasttry'),'another click finds the one open Last try');
reset role;
select is((select array_agg(wait_hours order by position) from public.journey_flow_messages where flow_id=(select v from made where kind='winback')),array[2160,2328],'Win back writes on day 90 and day 97');
select is((select array_agg(wait_hours order by position) from public.journey_flow_messages where flow_id=(select v from made where kind='lasttry')),array[4320,4656],'Last try writes on day 180 and day 194');
select lives_ok($$update public.journey_flow_messages set wait_hours=5040 where flow_id=(select v from made where kind='lasttry') and position=2$$,'210 days itself is fine');
update public.journey_flow_messages set wait_hours=4656 where flow_id=(select v from made where kind='lasttry') and position=2;
select is((select array_agg(distinct (c.checkpoint#>>'{journeyFlow,waitHours}')::integer) from public.reference_campaigns c join public.journey_flow_messages m on m.campaign_id=c.id where m.flow_id=(select v from made where kind='lasttry')),array[4320,4656],'its design tasks know the wait too');
select throws_ok($$update public.journey_flow_messages set wait_hours=5041$$,'23514',null,'the table keeps the same limit');
select throws_ok($$update public.journey_flows set kind='other'$$,'23514',null,'no other kind can be stored');

select * from finish();
rollback;
