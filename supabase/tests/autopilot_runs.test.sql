begin;
select no_plan();
-- Who may do what.
select ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.autopilot_runs'::regclass,'public.autopilot_items'::regclass)),'autopilot tables enforce RLS');
select ok(not has_table_privilege('authenticated','public.autopilot_items','INSERT') and not has_table_privilege('authenticated','public.autopilot_items','UPDATE') and not has_table_privilege('authenticated','public.autopilot_runs','UPDATE'),'the browser cannot write an answer or a plan directly');
select ok(not has_function_privilege('authenticated',f,'execute') and has_function_privilege('service_role',f,'execute'),f||' is for the worker only')
 from unnest(array['public.claim_autopilot_run(uuid)','public.save_autopilot_run(uuid,uuid,jsonb)','public.plan_autopilot_items(uuid,uuid,jsonb,text,jsonb)','public.start_autopilot_item(uuid,uuid,uuid,jsonb)','public.settle_autopilot_item(uuid,uuid,uuid,text,text)','public.autopilot_ready_cards(uuid,uuid)','public.remake_autopilot_emails(uuid,uuid,text[])','public.adjust_autopilot_plan(uuid,uuid,jsonb,jsonb,jsonb,jsonb)']) f;
select ok(not has_function_privilege('anon',f,'execute') and not has_function_privilege('service_role',f,'execute'),f||' is for the owner only')
 from unnest(array['public.answer_autopilot_draft(uuid,text,text,text,text,text)','public.finish_autopilot_review(uuid,jsonb)','public.stop_autopilot_item(uuid,uuid)','public.nudge_autopilot(uuid)']) f;

-- A finished text email made before Autopilot was on.
delete from public.campaign_controls where tenant_id='00000000-0000-4000-8000-000000000101';
insert into public.strategy_runs(id,tenant_id,start_on,state,pulse,offer_pick,plan,created_by) values
 ('00000000-0000-4000-8000-000000009910','00000000-0000-4000-8000-000000000101',current_date,'planned','{"offers":[]}','{"mode":"auto"}','{"slots":[{},{}]}','00000000-0000-4000-8000-000000000001');
insert into public.email_builds(id,tenant_id,run_id,slot,state,step,sample_draft,email,klaviyo_campaign_id,created_by)
 select ('00000000-0000-4000-8000-00000000991'||n)::uuid,'00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009910',n-1,'drafted','push',false,jsonb_build_object('plannedSendAt',now()+interval '9 days','sample',false),'C99'||n,'00000000-0000-4000-8000-000000000001' from generate_series(1,2) n;
create function pg_temp.act(who text,r text) returns void language sql as $$select set_config('request.jwt.claim.sub',who,true),set_config('request.jwt.claim.role',r,true),set_config('role',r,true)$$;
create function pg_temp.owner() returns void language sql as $$select pg_temp.act('00000000-0000-4000-8000-000000000001','authenticated')$$;
create function pg_temp.worker() returns void language sql as $$select pg_temp.act('','service_role')$$;
create function pg_temp.auto() returns integer language sql as $$select jsonb_array_length(public.auto_build_candidates('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select revision from public.campaign_controls where tenant_id='00000000-0000-4000-8000-000000000101')))$$;
create function pg_temp.seen(card text) returns text language sql as $$select public.autopilot_draft_versions('00000000-0000-4000-8000-000000000101')->>card$$;
create temp table lease(m jsonb);grant all on lease to public;

select pg_temp.owner();
select throws_ok($$select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009911','final','One')$$,'PT409',null,'no answer while Autopilot is off');
select lives_ok($$select public.set_campaign_mode('00000000-0000-4000-8000-000000000101',0,'autopilot',true)$$,'the owner turns Autopilot on');
select is((select state from public.autopilot_runs),'studying','it starts with the past campaigns');
select throws_ok($$select public.finish_autopilot_review('00000000-0000-4000-8000-000000000101','[]')$$,'PT409',null,'the review cannot end before the study');
select pg_temp.worker();
select is(pg_temp.auto(),0,'no earlier draft goes out before the owner answered');
insert into lease values(public.claim_autopilot_run('00000000-0000-4000-8000-000000000101'));
select is((select m->>'state' from lease),'studying','the worker gets the study');
select is(public.claim_autopilot_run('00000000-0000-4000-8000-000000000101'),null,'one worker at a time');
select throws_ok($$select public.save_autopilot_run('00000000-0000-4000-8000-000000000101',gen_random_uuid(),'{"state":"running"}')$$,'PT409',null,'another lease changes nothing');
select public.save_autopilot_run('00000000-0000-4000-8000-000000000101',(select (m->>'lease_token')::uuid from lease),'{"state":"reviewing","study":{"sent":12}}');
select is(public.claim_autopilot_run('00000000-0000-4000-8000-000000000101'),null,'the review waits for the owner, not for a worker');

-- His answers.
select pg_temp.act('00000000-0000-4000-8000-000000000005','authenticated');
select throws_ok($$select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009911','final','One')$$,'42501',null,'staff cannot call a campaign final');
select is((select count(*)::integer from public.autopilot_runs),0,'staff does not read his review');
select pg_temp.act('00000000-0000-4000-8000-000000000004','authenticated');
select throws_ok($$select public.finish_autopilot_review('00000000-0000-4000-8000-000000000101','[]')$$,'42501',null,'another workspace cannot end the review');
select pg_temp.owner();
select throws_ok($$select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','strategy-1','final','Idea')$$,'23514',null,'an idea without an email cannot be final');
select lives_ok($$select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','strategy-1','keep','Idea','Make it about the new cap')$$,'an idea can be kept');
select throws_ok($$select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009911','final','One')$$,'PT409',null,'final needs the version he read');
select throws_ok($$select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009911','final','One',null,'old')$$,'PT409',null,'an older version is not final');
select lives_ok($$select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009911','final','One',null,pg_temp.seen('00000000-0000-4000-8000-000000009911'))$$,'the owner calls one final');
select pg_temp.worker();
select is(pg_temp.auto(),1,'only the final one may go out');
reset role;
update public.email_builds set email=email||'{"subject":"Other words"}' where id='00000000-0000-4000-8000-000000009911';
select pg_temp.worker();
select is(pg_temp.auto(),0,'other words need his yes again');
select public.autopilot_ready_cards('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.autopilot_items where answer='final'),0,'so GROS asks about it again');
reset role;
update public.email_builds set email=email-'subject' where id='00000000-0000-4000-8000-000000009911';
select pg_temp.owner();
select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009911','final','One',null,pg_temp.seen('00000000-0000-4000-8000-000000009911'));
select pg_temp.owner();
select lives_ok($$select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009911',null,'One')$$,'an answer can be taken back');
select pg_temp.worker();
select is(pg_temp.auto(),0,'and then it does not go out');
select pg_temp.owner();
select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009911','final','One',null,pg_temp.seen('00000000-0000-4000-8000-000000009911'));
select lives_ok($$select public.finish_autopilot_review('00000000-0000-4000-8000-000000000101','[{"card":"00000000-0000-4000-8000-000000009911","title":"One"},{"card":"00000000-0000-4000-8000-000000009912","title":"Two"}]')$$,'the rest is left to GROS');
select is((select string_agg(answer,',' order by title) from public.autopilot_items),'keep,final,gros','his own answers stay');
reset role;
select throws_ok($$insert into public.build_delivery_jobs(tenant_id,actor_id,build_id,mode_revision,send_at,timezone,campaign_id,message_id,snapshot_email,snapshot_push) values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000009912',1,now()+interval '9 days','UTC','C992','M992','{}','{}')$$,'23514',null,'the database refuses an email that was not called final');
select lives_ok($$insert into public.build_delivery_jobs(tenant_id,actor_id,build_id,mode_revision,send_at,timezone,campaign_id,message_id,snapshot_email,snapshot_push) values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000009911',1,now()+interval '9 days','UTC','C991','M991','{}','{}')$$,'and takes the final one');
select pg_temp.owner();
select throws_ok($$select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009911','gros','One')$$,'PT409',null,'an email on its way is pulled back first');

-- The plan.
select pg_temp.worker();
delete from lease;insert into lease values(public.claim_autopilot_run('00000000-0000-4000-8000-000000000101'));
select is((select m->>'state' from lease),'running','then GROS plans');
select is(public.plan_autopilot_items('00000000-0000-4000-8000-000000000101',(select (m->>'lease_token')::uuid from lease),jsonb_build_array(
 jsonb_build_object('title','New cap','date',current_date+5,'keep',(select id from public.autopilot_items where card_id='strategy-1')),
 jsonb_build_object('title','Same day','date',current_date+5),
 jsonb_build_object('title','Best sellers','date',current_date+8)),'v1'),2,'one campaign of Autopilot a day');
select is((select state from public.autopilot_items where card_id='strategy-1'),'made','the kept idea is used');
select pg_temp.owner();
select throws_ok($$select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','strategy-1',null,'Idea')$$,'PT409',null,'a used idea is changed at its new campaign');
select pg_temp.worker();
create temp table made(j jsonb);grant all on made to public;
insert into made select public.start_autopilot_item('00000000-0000-4000-8000-000000000101',(select (m->>'lease_token')::uuid from lease),(select id from public.autopilot_items where title='New cap'),jsonb_build_object('mode','single','channel','email_text','title','New cap','date',current_date+5));
insert into made select public.start_autopilot_item('00000000-0000-4000-8000-000000000101',(select (m->>'lease_token')::uuid from lease),(select id from public.autopilot_items where title='New cap'),jsonb_build_object('mode','single','channel','email_text','title','New cap','date',current_date+5));
select is((select count(distinct j->>'id')::integer from made),1,'a retry makes no second campaign');
select throws_ok($$select public.start_autopilot_item('00000000-0000-4000-8000-000000000101',(select (m->>'lease_token')::uuid from lease),(select id from public.autopilot_items where title='New cap'),jsonb_build_object('mode','single','channel','sms','date',current_date+5))$$,'22023',null,'Autopilot sends no SMS');
select public.settle_autopilot_item('00000000-0000-4000-8000-000000000101',(select (m->>'lease_token')::uuid from lease),(select id from public.autopilot_items where title='New cap'),null,'The writer did not answer');
select is((select state||':'||error from public.autopilot_items where title='New cap'),'open:The writer did not answer','a failed try stays open with its reason');
select pg_temp.owner();
select lives_ok($$select public.stop_autopilot_item('00000000-0000-4000-8000-000000000101',(select id from public.autopilot_items where title='Best sellers'))$$,'the owner stops one that was planned');
select lives_ok($$select public.set_campaign_mode('00000000-0000-4000-8000-000000000101',1,'manual',true)$$,'back to Manual');
select pg_temp.worker();
select throws_ok($$select public.start_autopilot_item('00000000-0000-4000-8000-000000000101',(select (m->>'lease_token')::uuid from lease),(select id from public.autopilot_items where title='New cap'),'{}')$$,'PT409',null,'nothing more is made in Manual');
select is(public.claim_autopilot_run('00000000-0000-4000-8000-000000000101'),null,'and the worker leaves the store alone');
select pg_temp.owner();
select public.set_campaign_mode('00000000-0000-4000-8000-000000000101',2,'autopilot',true);
select is((select state from public.autopilot_runs),'studying','on again: it starts with the review again');
select is((select count(*)::integer from public.autopilot_items where answer in ('planned','final')),0,'what was planned or final but never scheduled needs a new yes');
select is((select state from public.autopilot_items where card_id='strategy-1'),'open','the idea he kept is planned again');
reset role;
select is((select state||coalesce(mode_revision::text,'') from public.build_delivery_jobs where build_id='00000000-0000-4000-8000-000000009911'),'ready','an email queued before is a draft again');
select pg_temp.act('00000000-0000-4000-8000-000000000004','authenticated');
select is((select count(*)::integer from public.autopilot_items),0,'another workspace reads no answers');
select is(public.autopilot_draft_versions('00000000-0000-4000-8000-000000000101'),'{}'::jsonb,'nor the versions of the drafts');
select throws_ok($$select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','strategy-1','gros','Idea')$$,'42501',null,'nor answers');
select throws_ok($$select public.stop_autopilot_item('00000000-0000-4000-8000-000000000101',gen_random_uuid())$$,'42501',null,'nor stops a campaign');

-- An idea he kept is not lost when its campaign cannot be made.
reset role;
update public.autopilot_runs set state='running',available_at=now()-interval '1 minute';
update public.autopilot_items set updated_at=now()-interval '1 day';
select pg_temp.worker();
delete from lease;insert into lease values(public.claim_autopilot_run('00000000-0000-4000-8000-000000000101'));
create function pg_temp.lease() returns uuid language sql as $$select (m->>'lease_token')::uuid from lease$$;
select public.plan_autopilot_items('00000000-0000-4000-8000-000000000101',pg_temp.lease(),'[]','v1',(select jsonb_build_array(jsonb_build_object('id',id,'reason','Which product?')) from public.autopilot_items where card_id='strategy-1'));
select is((select error from public.autopilot_items where card_id='strategy-1'),'Which product?','GROS says what it needs to know');
select ok((select planned_at is not null from public.autopilot_runs),'the plan is done for today');
select public.plan_autopilot_items('00000000-0000-4000-8000-000000000101',pg_temp.lease(),(select jsonb_build_array(jsonb_build_object('title','Kept','date',current_date+6,'keep',id)) from public.autopilot_items where card_id='strategy-1'),'v1');
reset role;
update public.autopilot_items set tries=3,state='making' where title='Kept';
select pg_temp.worker();
select public.settle_autopilot_item('00000000-0000-4000-8000-000000000101',pg_temp.lease(),(select id from public.autopilot_items where title='Kept'),null,'No writer');
select is((select string_agg(state,',' order by title) from public.autopilot_items where title in ('Idea','Kept')),'open,failed','the kept idea is open again');
select pg_temp.owner();
select public.answer_autopilot_draft('00000000-0000-4000-8000-000000000101','strategy-1','keep','Idea','About the cap');
select pg_temp.worker();
select public.plan_autopilot_items('00000000-0000-4000-8000-000000000101',pg_temp.lease(),'[]','v1');
select public.save_autopilot_run('00000000-0000-4000-8000-000000000101',pg_temp.lease(),jsonb_build_object('available_at',now()+interval '1 hour'));
select ok((select planned_at is null and available_at<=now() from public.autopilot_runs),'one he kept during the visit is planned right after it');

-- A design by the owner's Claude: held until it passed, and again after a pull back.
select pg_temp.owner();
create temp table design as select public.begin_client_design_campaign('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009921','00000000-0000-4000-8000-000000009922') id;grant all on design to public;
reset role;
insert into public.autopilot_items(tenant_id,actor_id,source,answer,state,card_id,title,day,plan)
 select '00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','autopilot','planned','made',id::text,'A design',current_date+9,'{}' from design;
create function pg_temp.cards() returns jsonb language sql as $$select public.autopilot_ready_cards('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001')$$;
create function pg_temp.plan_again() returns void language sql security definer as $$update public.autopilot_items set answer='planned',released_at=null where title='A design'$$;
create function pg_temp.held() returns text language sql security definer as $$select checkpoint->>'autopilotHold' from public.reference_campaigns where id=(select id from design)$$;
select pg_temp.worker();
select is(pg_temp.cards(),'[]'::jsonb,'a design nobody made yet does not go out');
select public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select id from design),'00000000-0000-4000-8000-000000009923','{"version":"v1","text":"Fixture"}');
select public.client_design_submit('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select id from design),'00000000-0000-4000-8000-000000009923',1,repeat('a',64),'{}','{"passed":false,"issues":[{"message":"Wrong price"}]}',null,null);
select is(pg_temp.cards(),'[]'::jsonb,'nor one that failed its checks');
select public.client_design_submit('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select id from design),'00000000-0000-4000-8000-000000009923',2,repeat('b',64),'{}','{"passed":true,"issues":[]}','{"subject":"Gift ideas","preview":"View the collection","html":"<p>Store content</p>","links":[]}','00000000-0000-4000-8000-000000000101/'||(select id::text from design)||'/review.jpg');
select is(pg_temp.held(),'true','Claude itself never releases it');
select is(pg_temp.cards(),(select jsonb_build_array(id) from design),'one that passed may go out');
select is(pg_temp.held(),'false','and its hold is off');
reset role;
update public.reference_campaigns set checkpoint=checkpoint||'{"autopilotHold":true}' where id=(select id from design);
select pg_temp.worker();
select is(pg_temp.cards(),'[]'::jsonb,'one he pulled back stays back');
select is(pg_temp.cards(),'[]'::jsonb,'also on the next sweep');
reset role;
select is((select answer from public.autopilot_items where title='A design'),'stopped','and Autopilot is done with it');
select throws_ok($$select public.queue_auto_reference('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select id from design),1,(select revision from public.campaign_controls where tenant_id='00000000-0000-4000-8000-000000000101'),'{"audience":"A"}',now()+interval '2 days')$$,'23514','The owner did not call this campaign final','the database refuses a design without a yes');
-- He scheduled it himself before the first sweep, and took it back.
select pg_temp.plan_again();
insert into public.reference_campaign_events(tenant_id,campaign_id,actor_id,revision,detail) select '00000000-0000-4000-8000-000000000101',id,'00000000-0000-4000-8000-000000000001',1,'{"action":"pullback_requested"}' from design;
select pg_temp.worker();
select is(pg_temp.cards(),'[]'::jsonb,'one he scheduled and took back himself is not sent again');
select is(pg_temp.held(),'true','its hold stays');
reset role;
select is((select answer from public.autopilot_items where title='A design'),'stopped','and it is stopped');
-- He accepted a design that failed its checks: that is not a yes to send it.
delete from public.reference_campaign_events where campaign_id=(select id from design);
update public.reference_campaigns set checkpoint=checkpoint||'{"ownerAccepted":true}' where id=(select id from design);
update public.client_design_submissions set qa='{"passed":false}' where job_id in (select id from public.client_design_jobs where campaign_id=(select id from design));
select pg_temp.plan_again();
select pg_temp.worker();
select is(pg_temp.cards(),'[]'::jsonb,'a design that failed its checks is not sent');
reset role;
select is((select count(*)::integer from public.autopilot_items where title='A design'),0,'GROS asks about it instead');
select is((select count(*)::integer from pg_trigger where tgname='autopilot_needs_yes'),1,'the gate is on the delivery table');

-- ASK-CHAT-001: an email that failed is made again, twice at most.
update public.autopilot_runs set state='running',available_at=now()-interval '1 minute',lease_token=null,lease_until=null;
insert into public.campaign_setups(id,tenant_id,actor_id,request_key,input,timezone,state,result) values('00000000-0000-4000-8000-000000009930','00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000009931','{}','UTC','submitted','{"jobs":[{"index":0,"kind":"email","id":"00000000-0000-4000-8000-000000009932"}]}');
insert into public.strategy_runs(id,tenant_id,start_on,state,pulse,offer_pick,plan,created_by) values('00000000-0000-4000-8000-000000009933','00000000-0000-4000-8000-000000000101',current_date,'planned','{"offers":[]}','{"mode":"auto"}','{"slots":[{}]}','00000000-0000-4000-8000-000000000001');
insert into public.email_builds(id,tenant_id,run_id,slot,state,error_code,created_by) values('00000000-0000-4000-8000-000000009932','00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009933',0,'failed','copy_failed','00000000-0000-4000-8000-000000000001');
insert into public.autopilot_items(tenant_id,actor_id,source,answer,state,card_id,title,day,plan,setup_id) values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','autopilot','planned','made','00000000-0000-4000-8000-000000009932','Failed one',current_date+11,'{}','00000000-0000-4000-8000-000000009930');
create function pg_temp.fail() returns void language sql security definer as $$update public.email_builds set state='failed',error_code='copy_failed' where run_id='00000000-0000-4000-8000-000000009933'$$;
create function pg_temp.remake(codes text[] default '{copy_failed}') returns integer language sql as $$select public.remake_autopilot_emails('00000000-0000-4000-8000-000000000101',pg_temp.lease(),codes)$$;
select pg_temp.worker();
delete from lease;insert into lease values(public.claim_autopilot_run('00000000-0000-4000-8000-000000000101'));
select throws_ok($$select public.remake_autopilot_emails('00000000-0000-4000-8000-000000000101',gen_random_uuid(),'{copy_failed}')$$,'PT409',null,'only the worker that holds the store makes an email again');
select throws_ok($$select public.remake_autopilot_emails('00000000-0000-4000-8000-000000000102',pg_temp.lease(),'{copy_failed}')$$,null,null,'and never one of another workspace');
select is(pg_temp.remake('{render_failed}'),0,'a reason that needs him is left alone');
select is(pg_temp.remake(),1,'a failed email is made again');
select is(pg_temp.remake(),0,'once at a time');
select ok((select i.card_id<>'00000000-0000-4000-8000-000000009932' and s.result#>>'{jobs,0,id}'=i.card_id and b.state='build_queued' from public.autopilot_items i join public.campaign_setups s on s.id=i.setup_id join public.email_builds b on b.id::text=i.card_id where i.title='Failed one'),'the campaign and its setup follow the new email');
select pg_temp.fail();
reset role;
-- The first try had reached Klaviyo; the second stopped before it had an email.
update public.email_builds set step='push',email='{}' where id='00000000-0000-4000-8000-000000009932';
insert into public.campaign_list_removals(tenant_id,actor_id,card_id,kind,state) values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000009932','build','removed');
select pg_temp.worker();
select is(pg_temp.remake(),0,'one he deleted never comes back');
reset role;
delete from public.campaign_list_removals where card_id='00000000-0000-4000-8000-000000009932';
select pg_temp.worker();
select is(pg_temp.remake(),1,'and a second time');
select is((select b.push_key from public.email_builds b join public.autopilot_items i on i.card_id=b.id::text where i.title='Failed one'),(select push_key from public.email_builds where id='00000000-0000-4000-8000-000000009932'),'with the key of the try that reached Klaviyo');
select pg_temp.fail();
select is(pg_temp.remake(),0,'after three tries he is asked');
reset role;
update public.autopilot_items set answer='stopped' where title='Failed one';
delete from public.email_builds where run_id='00000000-0000-4000-8000-000000009933' and id::text<>(select card_id from public.autopilot_items where title='Failed one');
select pg_temp.worker();
select is(pg_temp.remake(),0,'one he stopped is never made again');
reset role;

-- AUTO-RELOOK-001: after a change by hand GROS takes its own campaigns out.
insert into public.strategy_runs(id,tenant_id,start_on,state,pulse,offer_pick,plan,created_by) values('00000000-0000-4000-8000-000000009940','00000000-0000-4000-8000-000000000101',current_date,'planned','{"offers":[]}','{"mode":"auto"}','{"slots":[{},{},{}]}','00000000-0000-4000-8000-000000000001');
insert into public.email_builds(id,tenant_id,run_id,slot,state,step,sample_draft,email,klaviyo_campaign_id,created_by)
 select ('00000000-0000-4000-8000-00000000994'||n)::uuid,'00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009940',n-1,'drafted','push',false,jsonb_build_object('plannedSendAt',now()+interval '20 days','sample',false),'C94'||n,'00000000-0000-4000-8000-000000000001' from generate_series(1,3) n;
insert into public.autopilot_items(tenant_id,actor_id,source,answer,state,card_id,title,day,plan)
 select '00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','autopilot','planned','made','00000000-0000-4000-8000-00000000994'||n,'Relook '||n,current_date+20+n,jsonb_build_object('date',current_date+20+n) from generate_series(1,3) n;
insert into public.autopilot_items(tenant_id,actor_id,source,answer,state,title,day,plan) values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','autopilot','planned','open','Relook 4',current_date+30,'{}');
insert into public.build_delivery_jobs(tenant_id,actor_id,build_id,mode_revision,updated_at,send_at,timezone,campaign_id,message_id,snapshot_email,snapshot_push,state)
 select '00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',('00000000-0000-4000-8000-00000000994'||n)::uuid,1,now()-interval '1 day',case n when 1 then now()+interval '21 days' else now()+interval '1 hour' end,'UTC','C94'||n,'M94'||n,'{}','{}','scheduled' from generate_series(1,2) n;
insert into public.campaign_list_removals(tenant_id,actor_id,card_id,kind,state) values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000009943','build','removed');
create function pg_temp.item(name text) returns uuid language sql security definer as $$select id from public.autopilot_items where title=name$$;
create function pg_temp.drops(variadic names text[]) returns jsonb language sql as $$select jsonb_agg(jsonb_build_object('item',pg_temp.item(n),'reason','Same day as your campaign')) from unnest(names) n$$;
select pg_temp.worker();
select throws_ok($$select public.adjust_autopilot_plan('00000000-0000-4000-8000-000000000101',gen_random_uuid(),'{}')$$,'PT409',null,'only the worker that holds the store changes the plan');
select throws_ok($$select public.adjust_autopilot_plan('00000000-0000-4000-8000-000000000102',pg_temp.lease(),'{}')$$,null,null,'and never of another workspace');
select is(jsonb_array_length(public.adjust_autopilot_plan('00000000-0000-4000-8000-000000000101',pg_temp.lease(),jsonb_build_object('run','r','retry',1,'entries',jsonb_build_array(jsonb_build_object('own',pg_temp.item('Relook 1'),'claims',true),jsonb_build_object('own',pg_temp.item('Relook 2'),'claims',true))),pg_temp.drops('Relook 1','Relook 2','Relook 3','Relook 4'),'[]','{"changes":[{}]}')),2,'it takes out what it may');
select is((select string_agg(answer,',' order by title) from public.autopilot_items where title like 'Relook%'),'replaced,planned,stopped,replaced','one that goes out within the hour stays, one he deleted is stopped for good');
reset role;
select is((select intent||':'||state||':'||automation_hold from public.build_delivery_jobs where campaign_id='C941'),'pullback:queued:true','a scheduled one is pulled back from Klaviyo');
select is((select state from public.build_delivery_jobs where campaign_id='C942'),'scheduled','the other one is left alone');
select ok((select planned_at is null and seen->>'run'='r' and jsonb_array_length(relook->'out')=2 from public.autopilot_runs),'the look is kept and a new plan is due');
select ok(not private.autopilot_allows('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009941'),'one taken out is never sent by itself');
select is((select (seen->'entries'->0->>'claims')||','||(seen->'entries'->1->>'claims')||','||(seen ? 'retry')::text from public.autopilot_runs),'false,true,true','only what really went is marked out, and the rest is tried again');
-- Its pull back failed before Klaviyo did anything: it is asked again.
update public.build_delivery_jobs set state='blocked' where campaign_id='C941';
-- He scheduled the other one himself.
update public.build_delivery_jobs set mode_revision=null,send_at=now()+interval '9 days' where campaign_id='C942';
select pg_temp.worker();
select is(public.adjust_autopilot_plan('00000000-0000-4000-8000-000000000101',pg_temp.lease(),'{"entries":[]}',pg_temp.drops('Relook 2')),'[]'::jsonb,'one he scheduled himself is never pulled back');
reset role;
select is((select state from public.build_delivery_jobs where campaign_id='C941'),'queued','a failed pull back is tried again');
update public.build_delivery_jobs set mode_revision=1,updated_at=now() where campaign_id='C942';
select pg_temp.worker();
select is(public.adjust_autopilot_plan('00000000-0000-4000-8000-000000000101',pg_temp.lease(),'{"entries":[]}',pg_temp.drops('Relook 2')),'[]'::jsonb,'nor one that changed during the visit');
-- A design that Autopilot scheduled.
reset role;
update public.reference_campaigns set state='scheduled',send_at=now()+interval '9 days',updated_at=now()-interval '1 day',checkpoint=checkpoint||'{"autoModeRevision":1,"delivery":{"campaignId":"CD","messageId":"MD"}}' where id=(select id from design);
insert into public.autopilot_items(tenant_id,actor_id,source,answer,state,card_id,title,day,plan) select '00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','autopilot','planned','made',id::text,'Relook design',current_date+40,'{}' from design;
select pg_temp.worker();
select is(jsonb_array_length(public.adjust_autopilot_plan('00000000-0000-4000-8000-000000000101',pg_temp.lease(),'{"entries":[]}',pg_temp.drops('Relook design'))),1,'a scheduled design gives way too');
reset role;
select is((select state||(checkpoint->>'autopilotHold') from public.reference_campaigns where id=(select id from design)),'pulling_backtrue','through the same pull back');
-- He moved a campaign of Autopilot: its day follows, and the old day is free.
select pg_temp.worker();
select public.adjust_autopilot_plan('00000000-0000-4000-8000-000000000101',pg_temp.lease(),'{"run":"r2"}','[]',jsonb_build_array(jsonb_build_object('item',pg_temp.item('Relook 2'),'day',current_date+30)));
select is((select day||(plan->>'date') from public.autopilot_items where title='Relook 2'),(current_date+30)::text||(current_date+30)::text,'the plan knows the day he chose');
select is((select relook->'changes' from public.autopilot_runs),'[{}]'::jsonb,'a look without a change keeps what GROS said before');
reset role;
-- Two of them changed places.
insert into public.autopilot_items(tenant_id,actor_id,source,answer,state,card_id,title,day,plan) values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','autopilot','planned','made','swap','Relook swap',current_date+31,'{}');
select pg_temp.worker();
select public.adjust_autopilot_plan('00000000-0000-4000-8000-000000000101',pg_temp.lease(),'{"entries":[]}','[]',jsonb_build_array(jsonb_build_object('item',pg_temp.item('Relook 2'),'day',current_date+31),jsonb_build_object('item',pg_temp.item('Relook swap'),'day',current_date+30)));
select is((select string_agg((day-current_date)::text,',' order by title) from public.autopilot_items where title in ('Relook 2','Relook swap')),'31,30','also when two changed places');
select public.adjust_autopilot_plan('00000000-0000-4000-8000-000000000101',pg_temp.lease(),'{"entries":[]}','[]',jsonb_build_array(jsonb_build_object('item',pg_temp.item('Relook swap'),'day',current_date+31)));
select is((select day from public.autopilot_items where title='Relook swap'),current_date+30,'one moved onto a taken day waits for the next look');
reset role;
update public.autopilot_runs set available_at=now()+interval '1 day',problem=null;
select pg_temp.act('00000000-0000-4000-8000-000000000005','authenticated');
select throws_ok($$select public.nudge_autopilot('00000000-0000-4000-8000-000000000101')$$,'42501',null,'staff cannot wake it');
select pg_temp.act('00000000-0000-4000-8000-000000000004','authenticated');
select throws_ok($$select public.nudge_autopilot('00000000-0000-4000-8000-000000000101')$$,'42501',null,'another workspace cannot wake it');
select pg_temp.owner();
select public.nudge_autopilot('00000000-0000-4000-8000-000000000101');
reset role;
select ok((select available_at<=now()+interval '2 minutes' from public.autopilot_runs),'a change of the owner brings the next look forward');
update public.autopilot_runs set planned_at=now();
select pg_temp.worker();
select public.save_autopilot_run('00000000-0000-4000-8000-000000000101',pg_temp.lease(),jsonb_build_object('available_at',now()+interval '1 hour'));
select ok((select available_at<=now()+interval '2 minutes' from public.autopilot_runs),'also when he made it during a visit');
select * from finish();
rollback;
