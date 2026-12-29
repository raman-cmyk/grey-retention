begin;
select no_plan();

-- FLOW-EDIT-001: the draft of a live flow and its pushes.
-- Workspace 101: owner ...01, staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create temporary table js(k text primary key,v text not null);
grant all on js to authenticated,service_role;

select ok(bool_and(relrowsecurity),'both tables have RLS') from pg_class
  where oid in ('public.live_flow_drafts'::regclass,'public.live_flow_pushes'::regclass);
select ok(not bool_or(has_table_privilege(r,t,p)),'nobody writes the tables directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['public.live_flow_drafts','public.live_flow_pushes']) t, unnest(array['insert','update','delete']) p;
select ok(not bool_or(has_table_privilege('anon',t,'select')),'visitors read nothing')
  from unnest(array['public.live_flow_drafts','public.live_flow_pushes']) t;
select ok(not bool_or(has_function_privilege('anon',f,'execute')),'visitors call nothing')
  from unnest(array['public.save_live_flow_draft(uuid,text,integer,jsonb)','public.begin_live_flow_push(uuid,text,integer,uuid)','public.record_live_flow_push(uuid,uuid,uuid,text,jsonb,jsonb,text)']) f;
select ok(not has_function_privilege('authenticated','public.record_live_flow_push(uuid,uuid,uuid,text,jsonb,jsonb,text)','execute'),'only the server records what Klaviyo did');
select ok(not bool_or(has_function_privilege(r,'private.live_flow_busy(uuid,text)','execute')),'the busy check is not callable')
  from unnest(array['anon','authenticated','service_role']) r;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.save_live_flow_draft('00000000-0000-4000-8000-000000000101','Flw1',0,'[{"a":1}]'),1,'the first save');
select is(public.save_live_flow_draft('00000000-0000-4000-8000-000000000101','Flw1',1,'[{"a":1},{"a":2}]'),2,'the next save');
select throws_ok($$select public.save_live_flow_draft('00000000-0000-4000-8000-000000000101','Flw1',1,'[]')$$,'PT409',null,'an old page never overwrites a newer draft');
select throws_ok($$select public.save_live_flow_draft('00000000-0000-4000-8000-000000000101','../x',0,'[]')$$,'23514',null,'a flow id is an id');
select throws_ok($$select public.save_live_flow_draft('00000000-0000-4000-8000-000000000101','Flw9',0,'{}')$$,'23514',null,'a draft is a list');
select is((select jsonb_array_length(changes) from public.live_flow_drafts where klaviyo_flow='Flw1'),2,'the owner reads the draft');

select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select count(*) from public.live_flow_drafts)::int,1,'staff see it');
select throws_ok($$select public.save_live_flow_draft('00000000-0000-4000-8000-000000000101','Flw1',2,'[]')$$,'42501',null,'staff cannot change it');
select throws_ok($$select public.begin_live_flow_push('00000000-0000-4000-8000-000000000101','Flw1',2)$$,'42501',null,'staff cannot push');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*) from public.live_flow_drafts)::int,0,'another store sees nothing');
select throws_ok($$select public.save_live_flow_draft('00000000-0000-4000-8000-000000000101','Flw1',2,'[]')$$,'42501',null,'another store changes nothing');
select throws_ok($$select public.begin_live_flow_push('00000000-0000-4000-8000-000000000101','Flw1',2)$$,'42501',null,'another store pushes nothing');

select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.begin_live_flow_push('00000000-0000-4000-8000-000000000101','Flw1',1)$$,'PT409',null,'only the draft the owner saw is pushed');
insert into js values('push',public.begin_live_flow_push('00000000-0000-4000-8000-000000000101','Flw1',2)::text);
select throws_ok($$select public.begin_live_flow_push('00000000-0000-4000-8000-000000000101','Flw1',2)$$,'PT409',null,'one push at a time');
select throws_ok($$select public.save_live_flow_draft('00000000-0000-4000-8000-000000000101','Flw1',2,'[]')$$,'PT409',null,'the draft holds still during a push');

set local role service_role;
select pg_temp.as_worker();
select is(public.record_live_flow_push('00000000-0000-4000-8000-000000000102',(select v::uuid from js where k='push'),'00000000-0000-4000-8000-000000000001','done','[]'),false,'not for another store');
select is(public.record_live_flow_push('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='push'),'00000000-0000-4000-8000-000000000001','pushing','[{"step":"A1"}]'),true,'what a step was is kept first');
select is((select version from public.live_flow_drafts where klaviyo_flow='Flw1'),2,'the draft stays while it runs');
select is(public.record_live_flow_push('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='push'),'00000000-0000-4000-8000-000000000001','done','[{"step":"A1"}]','[]'),true,'the push ends');
select is((select changes from public.live_flow_drafts where klaviyo_flow='Flw1'),'[]'::jsonb,'and empties the draft');
select is(public.record_live_flow_push('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='push'),'00000000-0000-4000-8000-000000000001','refused','[]'),false,'an ended push stays as it ended');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.begin_live_flow_push('00000000-0000-4000-8000-000000000101','Flw1',3,'00000000-0000-4000-8000-00000000dead')$$,'22023',null,'only a known push is put back');
select throws_ok(format($$select public.begin_live_flow_push('00000000-0000-4000-8000-000000000101','Flw2',0,%L)$$,(select v from js where k='push')),'22023',null,'not the push of another flow');
insert into js values('back',public.begin_live_flow_push('00000000-0000-4000-8000-000000000101','Flw1',3,(select v::uuid from js where k='push'))::text);
select is((select kind from public.live_flow_pushes where id=(select v::uuid from js where k='back')),'restore','putting back is its own push');

-- The server stopped halfway: after three minutes the flow is free again.
reset role;
update public.live_flow_pushes set created_at=now()-interval '4 minutes' where id=(select v::uuid from js where k='back');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok($$select public.save_live_flow_draft('00000000-0000-4000-8000-000000000101','Flw1',3,'[]')$$,'a stopped push does not hold the flow forever');
select is((select state from public.live_flow_pushes where id=(select v::uuid from js where k='back')),'partly','and is not called done');

select is((select count(*) from public.live_flow_pushes)::int,2,'the owner sees both pushes');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*) from public.live_flow_pushes)::int,0,'another store sees no push');

select * from finish();
rollback;
