begin;
select no_plan();

-- FLOW-SPEED-001: the kept reads of a store's flows are for the server only.
select ok(not bool_or(has_table_privilege(r,'public.journey_reads',p)),'browser roles have no access to the kept reads')
  from unnest(array['anon','authenticated']) r, unnest(array['select','insert','update','delete','truncate']) p;
select ok(bool_and(has_table_privilege('service_role','public.journey_reads',p)),'the server keeps and forgets them')
  from unnest(array['select','insert','update','delete']) p;
select ok((select relrowsecurity from pg_class where oid='public.journey_reads'::regclass),'row security is on');

set local role service_role;
insert into public.journey_reads (tenant_id,name,source,value) values
  ('00000000-0000-4000-8000-000000000101','journey','a','{"v":1}'),
  ('00000000-0000-4000-8000-000000000102','journey','b','{"v":2}');
select throws_ok($$insert into public.journey_reads (tenant_id,name,source,value)
  values ('00000000-0000-4000-8000-000000000101','journey','a','{"v":3}')$$,'23505',null,'one read of a kind per workspace');
select throws_ok($$insert into public.journey_reads (tenant_id,name,source,value)
  values ('00000000-0000-4000-8000-000000000101','other','a','[]')$$,'23514',null,'only an object is kept');

-- Which read stays, whichever server ends first.
create function pg_temp.keep(v text, is_whole boolean, begun timestamptz, src text default 'a') returns text language sql as $$
  select public.keep_journey_read('00000000-0000-4000-8000-000000000101','race',src,jsonb_build_object('v',v),is_whole,begun)
$$;
create function pg_temp.now_kept() returns text language sql as $$
  select value->>'v' from public.journey_reads where tenant_id='00000000-0000-4000-8000-000000000101' and name='race'
$$;
select is(pg_temp.keep('one',true,now()-interval '9 minutes'),'kept','a first read is kept');
select is(pg_temp.keep('two',true,now()-interval '5 minutes'),'kept','a later one replaces it');
select is(pg_temp.keep('late',true,now()-interval '8 minutes'),'older','one that began earlier does not');
select is(pg_temp.keep('holes',false,now()-interval '4 minutes'),'partial','one with holes does not replace a whole one');
select is(pg_temp.now_kept(),'two','the whole one stays');
select public.forget_journey_read('00000000-0000-4000-8000-000000000101','race');
select is(pg_temp.now_kept(),null,'a forgotten read is gone');
select is(pg_temp.keep('back',true,now()-interval '1 minute'),'older','a read that was under way does not bring it back');
select is(pg_temp.keep('new',true,clock_timestamp()+interval '1 second'),'kept','a read after the change is kept');
select is(pg_temp.keep('other',false,now(),'b'),'older','not one from before the change, of any account');
update public.journey_reads set read_at=now()-interval '2 days' where name='race';
select is(pg_temp.keep('holes',false,clock_timestamp()+interval '2 seconds'),'kept','after a day one with holes is better than none');
select is(pg_temp.keep('b',false,clock_timestamp()+interval '1.5 seconds','b'),'kept','another account replaces it');
select public.forget_journey_read('00000000-0000-4000-8000-000000000101','never');
select is(public.keep_journey_read('00000000-0000-4000-8000-000000000101','never','a','{}',true,now()-interval '1 second'),'older',
  'a first read that was under way when a flow changed is not kept');
reset role;
select ok(not bool_or(has_function_privilege(r,f,'execute')),'browser roles cannot run the commands')
  from unnest(array['anon','authenticated']) r,
  unnest(array['public.keep_journey_read(uuid,text,text,jsonb,boolean,timestamptz)','public.forget_journey_read(uuid,text)']) f;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok('select * from public.journey_reads','42501',null,'a member cannot read them directly');
reset role;

select * from finish();
rollback;
