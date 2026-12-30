begin;
select no_plan();

-- FLOW-108: Left checkout and Browsed and left beside Left a cart. Workspace
-- 101: owner ...01, staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.build(kind text,request text,t text default '00000000-0000-4000-8000-000000000101') returns uuid language sql as $$
  select public.begin_journey_flow(t::uuid,request::uuid,kind,'[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":2},{"reference":"00000000-0000-4000-8000-000000002102","waitHours":48}]')
$$;
create temporary table made(k text primary key,v uuid);
grant all on made to authenticated;
select ok(not has_function_privilege('anon','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute')
  and not has_function_privilege('service_role','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute'),'the Build command kept its limits');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select pg_temp.build('browse','00000000-0000-4000-8000-000000007001')$$,'42501',null,'staff cannot build one');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select pg_temp.build('checkout','00000000-0000-4000-8000-000000007001')$$,'42501',null,'another store’s owner cannot either');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select pg_temp.build('other','00000000-0000-4000-8000-000000007001')$$,'22023',null,'only a kind GROS can build');
select throws_ok($$select pg_temp.build(null,'00000000-0000-4000-8000-000000007001')$$,'22023',null,'a kind is needed');

-- One page, one request key, two Build buttons.
insert into made values('checkout',pg_temp.build('checkout','00000000-0000-4000-8000-000000007001'));
insert into made values('browse',pg_temp.build('browse','00000000-0000-4000-8000-000000007001'));
select isnt((select v from made where k='browse'),(select v from made where k='checkout'),'each button makes its own flow');
select is(pg_temp.build('browse','00000000-0000-4000-8000-000000007001'),(select v from made where k='browse'),'the same click again opens it');
select is(pg_temp.build('browse','00000000-0000-4000-8000-000000007002'),(select v from made where k='browse'),'another click finds the one open flow of its kind');
select throws_ok($$select pg_temp.build('cart','00000000-0000-4000-8000-000000007003')$$,'23514',null,'a third flow within a minute waits');
reset role;
select is((select array_agg(kind order by kind) from public.journey_flows where tenant_id='00000000-0000-4000-8000-000000000101' and state<>'cancelled'),array['browse','checkout'],'both are there');
select is((select array_agg(distinct c.checkpoint#>>'{journeyFlow,kind}') from public.reference_campaigns c join public.journey_flow_messages m on m.campaign_id=c.id where m.flow_id=(select v from made where k='browse')),array['browse'],'its emails say which flow they belong to');

-- Deleting one leaves the other, and its key does not reopen it.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',(select v from made where k='checkout'))$$,'the owner deletes one');
select throws_ok($$select pg_temp.build('checkout','00000000-0000-4000-8000-000000007001')$$,'PT409',null,'an old page does not bring it back');
select is(pg_temp.build('browse','00000000-0000-4000-8000-000000007001'),(select v from made where k='browse'),'the other one stays');
reset role;
select throws_ok($$update public.journey_flows set kind='other'$$,'23514',null,'no other kind can be stored');

select * from finish();
rollback;
