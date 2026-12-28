begin;
select no_plan();

-- FLOW-103: saving a built flow in Klaviyo. Workspace 101: owner ...01,
-- staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create temporary table js(k text primary key,v text not null);
grant all on js to authenticated,service_role;

select ok((select relrowsecurity from pg_class where oid='public.journey_flow_saves'::regclass),'saves have RLS');
select ok(not bool_or(has_table_privilege(r,'public.journey_flow_saves',p)),'browser roles cannot read or write a save')
  from unnest(array['anon','authenticated']) r, unnest(array['select','insert','update','delete']) p;
select ok(not bool_or(has_table_privilege('service_role','public.journey_flow_saves',p)),'the server writes a save only through its commands')
  from unnest(array['insert','update','delete']) p;
select ok(not has_function_privilege('anon','public.claim_journey_flow_save(uuid,uuid)','execute'),'visitors cannot claim a save');
select ok(not has_function_privilege('service_role','public.claim_journey_flow_save(uuid,uuid)','execute'),'only an owner’s own session claims a save');
select ok(not has_function_privilege('authenticated','public.note_journey_flow_save(uuid,uuid,uuid,jsonb)','execute'),'a member cannot record progress');
select ok(not has_function_privilege('anon','public.note_journey_flow_save(uuid,uuid,uuid,jsonb)','execute') and not has_function_privilege('anon','public.finish_journey_flow_save(uuid,uuid,uuid,text,text,text)','execute'),'visitors cannot record anything');
select ok(not has_function_privilege('authenticated','public.finish_journey_flow_save(uuid,uuid,uuid,text,text,text)','execute'),'a member cannot record the result');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
insert into js values('flow',public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003001','cart','[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":1},{"reference":"00000000-0000-4000-8000-000000002102","waitHours":24}]')::text);
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>'{0,save}','null'::jsonb,'a new flow has no save');
select throws_ok(format($$select public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'PT409','Not every email is ready','a flow is saved only when every email is ready');
reset role;
update public.client_design_jobs set status='awaiting_approval'
where campaign_id=(select campaign_id from public.journey_flow_messages where flow_id=(select v::uuid from js where k='flow') and position=1);
set local role authenticated;
select throws_ok(format($$select public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'PT409',null,'one ready email of two is not enough');
reset role;
update public.client_design_jobs set status='awaiting_approval'
where campaign_id in (select campaign_id from public.journey_flow_messages where flow_id=(select v::uuid from js where k='flow'));
select is((select count(*)::integer from public.journey_flow_saves),0,'a refused claim leaves nothing behind');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok(format($$select public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'42501',null,'staff cannot save a flow in Klaviyo');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok(format($$select public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'42501',null,'another store owner cannot save it');
select throws_ok(format($$select public.claim_journey_flow_save('00000000-0000-4000-8000-000000000102',%L)$$,(select v from js where k='flow')),'PT409',null,'nor through their own workspace');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',gen_random_uuid())$$,'PT409',null,'a flow that is not there cannot be saved');

insert into js values('tok',public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'))->>'token');
select isnt((select v from js where k='tok'),null,'the first click gets a token');
select is(public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow')),null,'a second click right after gets none');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>>'{0,save,state}','saving','the screens see it being saved');
select throws_ok(format($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'PT409','This flow is in Klaviyo','a flow being saved is not deleted from GROS alone');
select throws_ok(format($$select public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',%L,%L,'{}')$$,(select v from js where k='flow'),(select v from js where k='tok')),'42501',null,'the owner’s session cannot record progress');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>>'{0,save,state}','saving','staff see where it stands');
select is((select count(*)::integer from jsonb_object_keys(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>'{0,save}') k where k not in ('state','flow','note','held','sending','asked','list')),0,'and nothing of what was made so far');

set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok(format($$select public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',%L,%L,'{}')$$,(select v from js where k='flow'),(select v from js where k='tok')),'42501',null,'recording needs the server’s own role in the token');
select throws_ok(format($$select public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',%L,%L,'paused')$$,(select v from js where k='flow'),(select v from js where k='tok')),'42501',null,'and so does the result');
select pg_temp.as_worker();
select is(public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),gen_random_uuid(),'{"images":{"a":"https://x.example/1"}}'),false,'another token records nothing');
select is(public.note_journey_flow_save('00000000-0000-4000-8000-000000000102',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok'),'{"images":{"a":"https://x.example/1"}}'),false,'nor the right token through another workspace');
select throws_ok(format($$select public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',%L,%L,'[]')$$,(select v from js where k='flow'),(select v from js where k='tok')),'22023',null,'progress is an object');
select throws_ok(format($$select public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',%L,%L,null)$$,(select v from js where k='flow'),(select v from js where k='tok')),'22023',null,'progress must be given');
select throws_ok(format($$select public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',%L,%L,'{"images":"oops"}')$$,(select v from js where k='flow'),(select v from js where k='tok')),'22023',null,'each kind of progress is an object');
select is(public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok'),'{"images":{"a":"https://x.example/1"},"fields":{"name":"Name"}}'),true,'the claim records a picture');
select is(public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok'),'{"images":{"b":"https://x.example/2","a":null},"templates":{"1":"Tpl1"},"asked":null}'),true,'and the next thing; a null takes nothing away');
select is((select progress from public.journey_flow_saves where flow_id=(select v::uuid from js where k='flow')),
  '{"images":{"a":"https://x.example/1","b":"https://x.example/2"},"fields":{"name":"Name"},"templates":{"1":"Tpl1"}}'::jsonb,'what was made is added to, never lost');
-- FLOW-109: the list the owner chose; the newest choice counts.
select public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok'),'{"list":{"id":"LstA"}}');
select public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok'),'{"list":{"id":"LstB"}}');
select is((select progress->'list' from public.journey_flow_saves where flow_id=(select v::uuid from js where k='flow')),'{"id":"LstB"}'::jsonb,'another list takes the first one’s place');
select throws_ok(format($$select public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',%L,%L,'live','Flw1')$$,(select v from js where k='flow'),(select v from js where k='tok')),'22023',null,'a save ends saved, paused or failed, never live');
select throws_ok(format($$select public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',%L,%L,'saved')$$,(select v from js where k='flow'),(select v from js where k='tok')),'22023',null,'saved needs the flow’s id');
select throws_ok(format($$select public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',%L,%L,null)$$,(select v from js where k='flow'),(select v from js where k='tok')),'22023',null,'an end must be named');
select throws_ok(format($$select public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',%L,%L,'saved','../flows')$$,(select v from js where k='flow'),(select v from js where k='tok')),'22023',null,'a flow is named by Klaviyo’s id');
select is(public.finish_journey_flow_save('00000000-0000-4000-8000-000000000102',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok'),'saved','Flw1'),false,'the right token through another workspace records nothing');
select is(public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),gen_random_uuid(),'saved','Flw1'),false,'another token cannot record the result');
select is(public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok'),'paused',null,'Klaviyo is busy'),true,'the claim records that it paused');
select is(public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok'),'{"templates":{"2":"Tpl2"}}'),false,'a finished claim records nothing more');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>>'{0,save,note}','Klaviyo is busy','the owner reads why it paused');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>>'{0,save,list}','LstB','and the list they chose is still chosen');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>'{0,save,held}','false'::jsonb,'a paused save that never asked Klaviyo for the flow does not hold it: it can still be deleted');
insert into js values('tok2',public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'))::text);
select isnt((select v::jsonb->>'token' from js where k='tok2'),(select v from js where k='tok'),'the next click gets a new token');
select is((select v::jsonb#>>'{progress,templates,1}' from js where k='tok2'),'Tpl1','and what was already made, so nothing is made twice');

set local role service_role;
select pg_temp.as_worker();
select is(public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok'),'saved','FlwOld'),false,'the first click’s token no longer records anything');
select is(public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select (v::jsonb->>'token')::uuid from js where k='tok2'),'{"asked":{"flow":"2026-12-28T10:00:00.000Z"}}'),true,'the claim records that it asked Klaviyo for the flow');
select is(public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select (v::jsonb->>'token')::uuid from js where k='tok2'),'saved','Flw1',''),true,'the claim records the draft flow');
select is(public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select (v::jsonb->>'token')::uuid from js where k='tok2'),'saved','Flw2',''),false,'it is recorded once; the flow never changes');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>'{0,save}','{"state":"saved","flow":"Flw1","note":"","held":true,"sending":null,"asked":null,"list":"LstB"}'::jsonb,'the screens show the saved draft');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'))#>>'{0,save,flow}','Flw1','and so does the flow’s own page');
select is(public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow')),null,'a saved flow is not saved again');
select throws_ok(format($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'PT409',null,'a saved flow is not deleted from GROS alone');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000102'),'[]'::jsonb,'another store sees nothing of it');

-- A save nobody finished: after ten minutes it reads as paused and the next
-- click takes it over. A failed one can be deleted again.
reset role;
update public.journey_flow_saves set state='saving',klaviyo_flow_id=null,updated_at=now()-interval '11 minutes'
where flow_id=(select v::uuid from js where k='flow');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>>'{0,save,state}','paused','a save stuck for ten minutes reads as paused');
select throws_ok(format($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'PT409',null,'a save nobody finished that asked Klaviyo for the flow may have made it: it is not deleted');
insert into js values('tok3',public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'))->>'token');
select isnt((select v from js where k='tok3'),null,'and the next click takes it over');
set local role service_role;
select pg_temp.as_worker();
select is(public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok3'),'paused',null,'Klaviyo did not answer'),true,'the claim pauses while the flow is in doubt');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok(format($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'PT409','This flow is in Klaviyo','a paused save that asked for the flow is not deleted');
insert into js values('tok3b',public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'))->>'token');
set local role service_role;
select pg_temp.as_worker();
select is(public.note_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok3b'),'{"asked":{"flow":""}}'),true,'a clear no from Klaviyo empties the mark');
select is(public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok3b'),'failed',null,repeat('x',400)),true,'the claim records a failure');
select is((select length(note) from public.journey_flow_saves where flow_id=(select v::uuid from js where k='flow')),300,'its reason is kept short');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>'{0,save,held}','false'::jsonb,'a refused flow is no longer held');
insert into js values('tok4',public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'))::text);
select is((select v::jsonb#>>'{progress,images,b}' from js where k='tok4'),'https://x.example/2','a failed save is tried again with what it already made');
set local role service_role;
select pg_temp.as_worker();
select is(public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select (v::jsonb->>'token')::uuid from js where k='tok4'),'failed',null,'Klaviyo refused'),true,'and can fail again');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok(format($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'a flow whose save failed can be deleted');
select throws_ok(format($$select public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'PT409','This flow was deleted','a deleted flow is not saved');

select * from finish();
rollback;
