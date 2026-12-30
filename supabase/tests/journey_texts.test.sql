begin;
select no_plan();

-- FLOW-115: texts in a flow. Workspace 101: owner ...01, staff ...05.
-- Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.step(extra jsonb) returns jsonb language sql as $$
  select jsonb_build_object('reference','00000000-0000-4000-8000-000000002101','waitHours',0)||extra
$$;
create function pg_temp.build(request text,kind text,steps jsonb) returns uuid language sql as $$
  select public.begin_journey_flow('00000000-0000-4000-8000-000000000101',request::uuid,kind,steps)
$$;
create temporary table made(name text,v uuid);
grant all on made to authenticated,service_role;

select ok(not has_function_privilege('anon','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute')
  and not has_function_privilege('service_role','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute')
  and has_function_privilege('authenticated','public.begin_journey_flow(uuid,uuid,text,jsonb,text,integer)','execute'),'the Build command kept its limits');
select ok(not has_function_privilege('anon','public.journey_flows_built(uuid,uuid)','execute')
  and has_function_privilege('authenticated','public.journey_flows_built(uuid,uuid)','execute'),'the read kept its limits');
select ok(not has_function_privilege('anon','public.client_design_submit_text(uuid,uuid,uuid,uuid,integer,text)','execute')
  and not has_function_privilege('authenticated','public.client_design_submit_text(uuid,uuid,uuid,uuid,integer,text)','execute')
  and has_function_privilege('service_role','public.client_design_submit_text(uuid,uuid,uuid,uuid,integer,text)','execute'),'only GROS’s server saves a text');
select ok(not has_function_privilege('anon','public.set_journey_text_smart_sending(uuid,boolean)','execute')
  and not has_function_privilege('service_role','public.set_journey_text_smart_sending(uuid,boolean)','execute')
  and has_function_privilege('authenticated','public.set_journey_text_smart_sending(uuid,boolean)','execute'),'the texts switch is for signed-in people');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007501','welcome',jsonb_build_array(pg_temp.step('{"channel":"text"}')))$$,'22023',null,'a flow of texts alone is refused');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007501','welcome',jsonb_build_array(pg_temp.step('{}'),pg_temp.step('{"channel":"push"}')))$$,'22023',null,'another channel is refused');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007501','welcome',jsonb_build_array(pg_temp.step('{}'),pg_temp.step('{"channel":null}')))$$,'22023',null,'so is an empty one');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007501','welcome',jsonb_build_array(pg_temp.step('{}'),pg_temp.step('{"channel":"text","waitMinutes":60}')))$$,'22023',null,'an hour is not minutes');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000007501','welcome',jsonb_build_array(pg_temp.step('{}'),pg_temp.step('{"channel":"text","waitMinutes":"10"}')))$$,'22023',null,'minutes are a number');
insert into made select 'flow',pg_temp.build('00000000-0000-4000-8000-000000007501','welcome',jsonb_build_array(
  pg_temp.step('{}'),pg_temp.step('{"channel":"text","waitMinutes":10}'),pg_temp.step('{"channel":"email","waitHours":48}')));
insert into made select 'plain',pg_temp.build('00000000-0000-4000-8000-000000007502','cart',jsonb_build_array(pg_temp.step('{"waitHours":1}')));
reset role;
insert into made select 'email',campaign_id from public.journey_flow_messages where flow_id=(select v from made where name='flow') and position=1;
insert into made select 'text',campaign_id from public.journey_flow_messages where flow_id=(select v from made where name='flow') and position=2;
select results_eq($$select position::int,channel,wait_hours::int,wait_minutes::int from public.journey_flow_messages where flow_id=(select v from made where name='flow') order by position$$,
  $$values (1,'email',0,0),(2,'text',0,10),(3,'email',48,0)$$,'each message keeps its channel and its wait');
select is((select (checkpoint->'journeyFlow')-'flow'::text from public.reference_campaigns where id=(select v from made where name='text')),
  '{"kind":"welcome","position":2,"of":3,"waitHours":0,"pack":null,"texts":true,"waitMinutes":10}'::jsonb,'the text’s task knows its place and that the flow has texts');
select is((select checkpoint#>'{journeyFlow,texts}' from public.reference_campaigns c join public.journey_flow_messages m on m.campaign_id=c.id where m.flow_id=(select v from made where name='plain')),null,'a flow of emails is stored as before');

create function pg_temp.claim(job uuid,lease text) returns void language sql as $$
  select from public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',job,lease::uuid,'{"version":"text.1","text":"Fixture"}'::jsonb)
$$;
create function pg_temp.submit(job uuid,lease text,version integer,words text,who text default '00000000-0000-4000-8000-000000000001',store text default '00000000-0000-4000-8000-000000000101') returns jsonb language sql as $$
  select public.client_design_submit_text(store::uuid,who::uuid,job,lease::uuid,version,words)
$$;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select throws_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a1',1,'Hi there')$$,'PT409',null,'a text that was not claimed is not saved');
select lives_ok($$select pg_temp.claim((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a1')$$,'a text is claimed like an email');
select lives_ok($$select pg_temp.claim((select v from made where name='email'),'00000000-0000-4000-8000-0000000000a2')$$,'and the email too');
select throws_ok($$select pg_temp.submit((select v from made where name='email'),'00000000-0000-4000-8000-0000000000a2',1,'Hi there')$$,'22023',null,'words never take the place of an email');
select throws_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a1',1,'Hi {{ first_name }}')$$,'22023',null,'nothing Klaviyo reads as code');
select throws_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a1',1,'')$$,'22023',null,'not an empty text');
select throws_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a1',1,repeat('a',301))$$,'22023',null,'and not a long one');
select throws_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a9',1,'Hi there')$$,'PT409',null,'another lease is refused');
select throws_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a1',2,'Hi there')$$,'PT409',null,'a version is not skipped');
select throws_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a1',1,'Hi there','00000000-0000-4000-8000-000000000005')$$,'42501',null,'staff cannot save one');
select throws_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a1',1,'Hi there','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000102')$$,'42501',null,'another store’s owner cannot reach it');
select is((select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a1',1,'Hi there')->>'status'),'awaiting_approval','the claimed text is saved');
select is((select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a1',1,'Hi there')->>'status'),'awaiting_approval','sending the same words again changes nothing');
select throws_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a1',1,'Other words')$$,'PT409',null,'other words need a new version');
reset role;
select is((select count(*) from public.client_design_submissions where job_id=(select v from made where name='text')),1::bigint,'one version is kept');
select is((select jsonb_build_object('state',state,'draft',draft,'phone',phone_path,'error',error) from public.reference_campaigns where id=(select v from made where name='text')),
  '{"state":"ready","draft":{"text":"Hi there"},"phone":null,"error":null}'::jsonb,'the flow holds the words and no picture');
select is((select lease_until from public.client_design_jobs where id=(select v from made where name='text')),null,'the lease is given back');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select jsonb_path_query_array(public.journey_flows_built('00000000-0000-4000-8000-000000000101',(select v from made where name='flow')),'$[0].messages[*].text')),'[null,"Hi there",null]'::jsonb,'a member reads the words');
select is((select jsonb_path_query_array(public.journey_flows_built('00000000-0000-4000-8000-000000000101',(select v from made where name='flow')),'$[0].messages[*].wait_minutes')),'[0,10,0]'::jsonb,'with the minutes');
select throws_ok($$select public.set_journey_text_smart_sending('00000000-0000-4000-8000-000000000101',false)$$,'42501',null,'staff cannot switch texts');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select public.set_journey_text_smart_sending('00000000-0000-4000-8000-000000000101',false)$$,'42501',null,'nor can another store’s owner');

-- Change by chat and undo work on a text as on an email.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
insert into made select 'change',public.ask_journey_flow_change('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000007511',(select v from made where name='flow'),2::smallint,'Make it friendlier');
reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select lives_ok($$select pg_temp.claim((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a3')$$,'the change opens the text again');
select lives_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a3',2,'Hey, good to see you')$$,'Claude saves the new words');
reset role;
select is((select state from public.journey_flow_changes where campaign_id=(select v from made where name='text')),'done','the change is done');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok($$select public.undo_journey_flow_change('00000000-0000-4000-8000-000000000101',(select v from made where name='flow'),(select id from public.journey_flow_changes where campaign_id=(select v from made where name='text')))$$,'the owner takes it back');
select is((select jsonb_path_query_first(public.journey_flows_built('00000000-0000-4000-8000-000000000101',(select v from made where name='flow')),'$[0].messages[1].text')),'"Hi there"'::jsonb,'and has the first words again');


-- A problem Claude reported stays open for the owner, also with a new text.
-- (Taking a change back kept the first words as version 3.)
select public.ask_journey_flow_change('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000007512',(select v from made where name='flow'),2::smallint,'Say it another way');
reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select pg_temp.claim((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a4');
select public.client_design_problem('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from made where name='text'),'00000000-0000-4000-8000-0000000000a4','No approved fact for this');
select is((select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a4',4,'Good to have you here')->>'status'),'needs_you','the owner still has to look');
reset role;
select is((select jsonb_build_object('state',c.state,'draft',c.draft,'reason',c.error like '%No approved fact%','lease',j.lease_until is not null) from public.reference_campaigns c join public.client_design_jobs j on j.campaign_id=c.id where c.id=(select v from made where name='text')),
  '{"state":"failed","draft":{"text":"Good to have you here"},"reason":true,"lease":true}'::jsonb,'with the words, the reason and the lease kept');
select is((select count(*) from public.journey_flow_changes where campaign_id=(select v from made where name='text') and state='open'),1::bigint,'and the change is not called done');
update public.client_design_jobs set lease_until=now()-interval '1 minute' where id=(select v from made where name='text');
set local role service_role;
select throws_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a4',5,'Too late')$$,'PT409',null,'a lease that ended saves nothing');
select pg_temp.claim((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a5');
select is((select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a5',5,'So glad you are here')->>'status'),'awaiting_approval','claimed again, it is ready');
reset role;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');

select throws_ok($$select public.set_journey_text_smart_sending('00000000-0000-4000-8000-000000000101',null)$$,'22023',null,'on or off, nothing else');
select lives_ok($$select public.set_journey_smart_sending('00000000-0000-4000-8000-000000000101',true)$$,'emails on');
select lives_ok($$select public.set_journey_text_smart_sending('00000000-0000-4000-8000-000000000101',false)$$,'texts off');
select results_eq($$select smart_sending,text_smart_sending from public.journey_settings$$,$$values (true,false)$$,'the two switches are apart');

-- A deleted flow takes no more words.
select public.ask_journey_flow_change('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000007513',(select v from made where name='flow'),2::smallint,'Shorter');
reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select pg_temp.claim((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a7');
reset role;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select public.cancel_journey_flow('00000000-0000-4000-8000-000000000101',(select v from made where name='flow'));
reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select throws_ok($$select pg_temp.submit((select v from made where name='text'),'00000000-0000-4000-8000-0000000000a7',6,'Hello again')$$,'PT409',null,'a deleted flow takes no more words');
reset role;

select * from finish();
rollback;
