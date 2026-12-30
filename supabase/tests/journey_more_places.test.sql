begin;
select no_plan();

-- FLOW-114: a flow for every other place on the journey. Workspace 101:
-- owner ...01, staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.build(request text,kind text,first integer) returns uuid language sql as $$
  select public.begin_journey_flow('00000000-0000-4000-8000-000000000101',request::uuid,kind,jsonb_build_array(
    jsonb_build_object('reference','00000000-0000-4000-8000-000000002101','waitHours',first)))
$$;
create temporary table kinds(n integer,kind text);
insert into kinds select row_number() over (),k from unnest(array['visit','restock','firstproduct','shipped','delivered','checkin','again','second','best',
  'substart','subcheckin','subupcoming','subskipped','subfailed','subcancelled']) k;
create temporary table made(kind text,v uuid);
grant all on made,kinds to authenticated;
select ok(not has_function_privilege('anon','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute')
  and not has_function_privilege('service_role','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute')
  and has_function_privilege('authenticated','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute'),'the Build command kept its limits');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007401','shipped',0)$$,'42501',null,'staff cannot build one');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007401','shipped',0)$$,'42501',null,'another store’s owner cannot either');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007401','Shipped',0)$$,'22023',null,'a kind is spelled one way');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007401','birthday',0)$$,'22023',null,'a kind GROS does not know is refused');
reset role;

-- Two a minute is the limit, so each pair is made to look older.
create function pg_temp.build_all() returns void language plpgsql as $$
declare k record;
begin
  for k in select * from kinds order by n loop
    set local role authenticated;
    insert into made values(k.kind,pg_temp.build('00000000-0000-4000-8000-0000000075'||lpad(k.n::text,2,'0'),k.kind,k.n));
    reset role;
    update public.journey_flows set created_at=now()-interval '2 minutes' where id=(select v from made where made.kind=k.kind);
  end loop;
end $$;
select lives_ok('select pg_temp.build_all()','the owner can build every one of them');
select is((select count(distinct v) from made),15::bigint,'they are fifteen flows');
select is((select count(*) from kinds k join made m using(kind) join public.journey_flows f on f.id=m.v and f.kind=k.kind
  join public.journey_flow_messages e on e.flow_id=f.id and e.position=1 and e.wait_hours=k.n
  join public.reference_campaigns c on c.id=e.campaign_id and c.checkpoint#>>'{journeyFlow,kind}'=k.kind),15::bigint,'each keeps its own kind and wait, and its design task knows them');
set local role authenticated;
select is(pg_temp.build('00000000-0000-4000-8000-000000007402','best',1),(select v from made where kind='best'),'another click finds the one that is open');
reset role;
select throws_ok($$update public.journey_flows set kind='other'$$,'23514',null,'no other kind can be stored');

select * from finish();
rollback;
