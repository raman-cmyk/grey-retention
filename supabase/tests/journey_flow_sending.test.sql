begin;
select no_plan();

-- FLOW-104: turning a saved flow on and off, and the Smart Sending
-- setting. Workspace 101: owner ...01, staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create temporary table js(k text primary key,v text not null);
grant all on js to authenticated,service_role;

select ok((select relrowsecurity from pg_class where oid='public.journey_settings'::regclass),'the settings have RLS');
select ok(not bool_or(has_table_privilege(r,'public.journey_settings',p)),'nobody writes the settings directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete']) p;
select ok(not has_table_privilege('anon','public.journey_settings','select'),'visitors cannot read the settings');
select ok(not has_function_privilege('anon','public.set_journey_smart_sending(uuid,boolean)','execute'),'visitors cannot change Smart Sending');
select ok(not has_function_privilege('service_role','public.set_journey_smart_sending(uuid,boolean)','execute'),'only an owner’s own session changes Smart Sending');
select ok(not bool_or(has_function_privilege(r,f,'execute')),'no browser role records what was asked of Klaviyo or what it confirmed')
  from unnest(array['anon','authenticated']) r,
    unnest(array['public.mark_journey_flow_sending(uuid,uuid,text,text,uuid)','public.ask_journey_flow_sending(uuid,uuid,text,text,uuid)','private.journey_owner(uuid,uuid)']) f;
select ok(not bool_or(has_function_privilege(r,'private.journey_flow_save_holds(public.journey_flow_saves)','execute')),'the hold rule is not callable from a browser')
  from unnest(array['anon','authenticated']) r;

-- A flow, built and being saved.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
insert into js values('flow',public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003001','cart','[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":1},{"reference":"00000000-0000-4000-8000-000000002102","waitHours":24}]')::text);
reset role;
update public.client_design_jobs set status='awaiting_approval'
where campaign_id in (select campaign_id from public.journey_flow_messages where flow_id=(select v::uuid from js where k='flow'));
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
insert into js values('tok',public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'))->>'token');
select throws_ok(format($$select public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',%L,'Flw1','live','00000000-0000-4000-8000-000000000001')$$,(select v from js where k='flow')),'42501',null,'the owner’s own session cannot record that a flow is on');

set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok(format($$select public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',%L,'Flw1','live','00000000-0000-4000-8000-000000000001')$$,(select v from js where k='flow')),'42501',null,'recording needs the server’s own role in the token');
select pg_temp.as_worker();
select is(public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'Flw1','live','00000000-0000-4000-8000-000000000001'),false,'a flow that is not saved yet is never recorded as on');
select is(public.finish_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),(select v::uuid from js where k='tok'),'saved','Flw1',''),true,'the draft flow is saved');
select throws_ok(format($$select public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',%L,'Flw1','manual','00000000-0000-4000-8000-000000000001')$$,(select v from js where k='flow')),'22023',null,'a flow is recorded as live, off or gone, nothing else');
select throws_ok(format($$select public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',%L,'Flw1',null,'00000000-0000-4000-8000-000000000001')$$,(select v from js where k='flow')),'22023',null,'the state must be named');
select throws_ok(format($$select public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',%L,'Flw1','live',null)$$,(select v from js where k='flow')),'22023',null,'and who changed it');
select throws_ok(format($$select public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',%L,null,'live','00000000-0000-4000-8000-000000000001')$$,(select v from js where k='flow')),'22023',null,'and which Klaviyo flow');
select is(public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'FlwTheirs','live','00000000-0000-4000-8000-000000000001'),false,'only the flow GROS saved is recorded, never another id');
select is(public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000102',(select v::uuid from js where k='flow'),'Flw1','live','00000000-0000-4000-8000-000000000004'),false,'nor through another workspace');
select throws_ok(format($$select public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',%L,'Flw1','live','00000000-0000-4000-8000-000000000004')$$,(select v from js where k='flow')),'42501',null,'never in the name of another store’s owner');
select throws_ok(format($$select public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',%L,'Flw1','live','00000000-0000-4000-8000-000000000005')$$,(select v from js where k='flow')),'42501',null,'nor of a member of staff');
select throws_ok(format($$select public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',%L,'Flw1','live','00000000-0000-4000-8000-00000000ffff')$$,(select v from js where k='flow')),'42501',null,'nor of someone unknown');
select is((select sending from public.journey_flow_saves where flow_id=(select v::uuid from js where k='flow')),null,'nothing was recorded by the refused tries');
-- What GROS is about to ask is recorded first, with the same rules.
select throws_ok(format($$select public.ask_journey_flow_sending('00000000-0000-4000-8000-000000000101',%L,'Flw1','gone','00000000-0000-4000-8000-000000000001')$$,(select v from js where k='flow')),'22023',null,'GROS asks for on or off only');
select throws_ok(format($$select public.ask_journey_flow_sending('00000000-0000-4000-8000-000000000101',%L,'Flw1','live','00000000-0000-4000-8000-000000000005')$$,(select v from js where k='flow')),'42501',null,'asked only in an owner’s name');
select is(public.ask_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'FlwTheirs','live','00000000-0000-4000-8000-000000000001'),false,'never for another Klaviyo flow');
select is(public.ask_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'Flw1','live','00000000-0000-4000-8000-000000000001'),true,'the request is recorded before Klaviyo is asked');
select is((select concat_ws(' ',sending_asked,sending_asked_by::text,(sending_asked_at is not null)::text,sending) from public.journey_flow_saves where flow_id=(select v::uuid from js where k='flow')),'live 00000000-0000-4000-8000-000000000001 true','with who and when, and nothing is said to be confirmed');
select is(public.ask_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'Flw1',null,'00000000-0000-4000-8000-000000000001'),true,'a clear no takes it back');
select ok((select sending_asked is null and sending_asked_at is null and sending_asked_by is null from public.journey_flow_saves where flow_id=(select v::uuid from js where k='flow')),'and leaves nothing open');
select is(public.ask_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'Flw1','live','00000000-0000-4000-8000-000000000001'),true,'asked again');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>>'{0,save,asked}','live','the screens see that it is asked and not confirmed');
select throws_ok(format($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'PT409','This flow is in Klaviyo','and it cannot be deleted here');
set local role service_role;
select pg_temp.as_worker();
select is(public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'Flw1','live','00000000-0000-4000-8000-000000000001'),true,'the server records that Klaviyo confirmed it is on');
select is((select sending_asked from public.journey_flow_saves where flow_id=(select v::uuid from js where k='flow')),null,'a confirmed change is no longer open');
select is((select sending_by::text||' '||(sending_at is not null)::text from public.journey_flow_saves where flow_id=(select v::uuid from js where k='flow')),'00000000-0000-4000-8000-000000000001 true','with who turned it on, and when');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>'{0,save}','{"state":"saved","flow":"Flw1","note":"","held":true,"sending":"live","asked":null,"list":null}'::jsonb,'the screens get what Klaviyo last confirmed');
select throws_ok(format($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'PT409','This flow is in Klaviyo','a live flow is not deleted from GROS');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>>'{0,save,sending}','live','staff see that it is on');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000102'),'[]'::jsonb,'another store sees nothing of it');

set local role service_role;
select pg_temp.as_worker();
select is(public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'Flw1','off','00000000-0000-4000-8000-000000000001'),true,'and that it is off again');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>>'{0,save,sending}','off','the screens see it off');
select throws_ok(format($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'PT409',null,'a flow that is off is still in Klaviyo: not deleted from GROS');

-- Klaviyo no longer has the flow: it is not held, and can be deleted here.
set local role service_role;
select pg_temp.as_worker();
select is(public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'Flw1','gone','00000000-0000-4000-8000-000000000001'),true,'the server records that Klaviyo no longer has it');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>'{0,save,held}','false'::jsonb,'a flow Klaviyo just said it no longer has is not held');
select is(public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow')),null,'it is not saved a second time');
-- One wrong "gone" must not leave the flow open to deletion for good.
reset role;
update public.journey_flow_saves set sending_at=now()-interval '3 minutes' where flow_id=(select v::uuid from js where k='flow');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>'{0,save,held}','true'::jsonb,'minutes later the flow is held again until Klaviyo is asked again');
select throws_ok(format($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'PT409','This flow is in Klaviyo','and an old "gone" does not let it be deleted');
set local role service_role;
select pg_temp.as_worker();
select is(public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'Flw1','off','00000000-0000-4000-8000-000000000001'),true,'found again, it is recorded as off');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101')#>'{0,save,held}','true'::jsonb,'and held again');
set local role service_role;
select pg_temp.as_worker();
select is(public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'Flw1','gone','00000000-0000-4000-8000-000000000001'),true,'gone for good');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok(format($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'42501',null,'staff still cannot delete it');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok(format($$select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',%L)$$,(select v from js where k='flow')),'the owner deletes a flow Klaviyo no longer has');
select is(public.journey_flows_built('00000000-0000-4000-8000-000000000101'),'[]'::jsonb,'and it is gone from the screens');
set local role service_role;
select pg_temp.as_worker();
select is(public.mark_journey_flow_sending('00000000-0000-4000-8000-000000000101',(select v::uuid from js where k='flow'),'Flw1','live','00000000-0000-4000-8000-000000000001'),false,'a flow deleted in GROS is never recorded as on');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select isnt(public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003002','cart','[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":1},{"reference":"00000000-0000-4000-8000-000000002102","waitHours":24}]')::text,(select v from js where k='flow'),'and the owner can build the flow again');

-- Smart Sending: on until the owner turns it off.
select is((select count(*)::integer from public.journey_settings),0,'a store has no row until its owner chooses');
select throws_ok($$select public.set_journey_smart_sending('00000000-0000-4000-8000-000000000101',null)$$,'22023',null,'the choice is on or off');
select lives_ok($$select public.set_journey_smart_sending('00000000-0000-4000-8000-000000000101',false)$$,'the owner turns Smart Sending off');
select is((select smart_sending::text||' '||updated_by::text from public.journey_settings where tenant_id='00000000-0000-4000-8000-000000000101'),'false 00000000-0000-4000-8000-000000000001','it is saved with who changed it');
select lives_ok($$select public.set_journey_smart_sending('00000000-0000-4000-8000-000000000101',true)$$,'and on again');
select is((select array_agg(smart_sending) from public.journey_settings),array[true],'one row per store, changed in place');
select throws_ok($$insert into public.journey_settings(tenant_id,smart_sending) values ('00000000-0000-4000-8000-000000000102',false)$$,'42501',null,'no row is written past the command');
select throws_ok($$update public.journey_settings set smart_sending=false$$,'42501',null,'nor changed past it');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.set_journey_smart_sending('00000000-0000-4000-8000-000000000101',false)$$,'42501',null,'staff cannot change Smart Sending');
select is((select count(*)::integer from public.journey_settings),1,'staff read their store’s choice');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select public.set_journey_smart_sending('00000000-0000-4000-8000-000000000101',false)$$,'42501',null,'another store’s owner cannot change it');
select is((select count(*)::integer from public.journey_settings),0,'nor read it');
select lives_ok($$select public.set_journey_smart_sending('00000000-0000-4000-8000-000000000102',false)$$,'they set their own');
select is((select array_agg(smart_sending) from public.journey_settings),array[false],'and read only their own');
reset role;
select is((select smart_sending from public.journey_settings where tenant_id='00000000-0000-4000-8000-000000000101'),true,'the first store’s choice is untouched');

select * from finish();
rollback;
